import { DEFAULT_ROOF_SHEET_SPEC } from '../../constants/roofSheetSpec';
import React, { useState, useMemo, useEffect, useRef } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { inspectorDrawerVariants } from '../../ui/motion';
import { SegmentedControl } from '../../ui/primitives';
import { ActivityLogItem, CoilMaterial, FlashingProfile, Project, Quote, RoofingProfile } from '../../types/crm';
import type { OffcutSiteOverride } from '../../types/offcutPlan';
import {
  EdgeType,
  Point2D,
  RoofOutline,
  RoofLevel,
  SkeletonLine,
  PlanEdge,
  RoofPlane,
  SheetSpec,
  LayoutResult,
  RoofOutlinePresetKey,
  RoofAsset,
  PitchBreakLine,
  RoofFlashingAssignment,
  AssignableRoofLine,
  RoofLifecycleStage,
  RoofInstallProgress,
  ExactRoofModelSnapshot,
  RoofBomSummary,
  RoofPlanUnderlay,
  SkeletonLineType,
  TakeoffCompletenessIssue,
  WallCladdingType,
  WallFacet,
  WallFacetKind,
  WallFilterMode,
  WallHeightSource,
  WallPlan,
  OrderPack,
  SheetOrderComparisonSummary,
  SheetOrderMode,
  WindZoneCode,
  RoofProfileFamily,
  VentedRidgeOption,
  FlashingRuleSet,
  FlashingRuleContext,
  RoofLineFlashingKind,
  EnvelopeRevisionKind,
  EnvelopeSnapshot,
  FlashingRebuildConflict,
  PitchRuleConflict
} from '../../types/exactRoofing';
import {
  evaluatePlanesPitchCompliance,
  recomputeRoofModelState
} from '../../utils/recomputeGeometry';
import {
  appendMeasuredEnvelopeHistory,
  buildEnvelopeSnapshot,
  getLatestMeasuredEnvelope,
  getNextEnvelopeRevision
} from '../../utils/envelopeSnapshot';
import { captureRoofStillDataUrl } from '../../utils/canvasStillCapture';
import {
  getPresetOutline,
  buildOutlineFromPoints,
  classifyOutlineEdge,
  scaleSkeletonUniformly,
  isPointInPolygon,
  setEdgeWall,
  updateEdgeLength,
  getAssignableRoofLinesMultiLevel,
  computeFlashingPieceBreakdown,
  getRoofEdgeTypeMeta,
  applyEdgeType,
  applySkeletonLineType,
  applyEaveSetback,
  applyEaveHeightToEdges,
  unsuppressOutlineEdges,
  remapSkeletonForOutlineResize,
  isStationaryEdgeType,
  getAllOutlineEdges,
  addCourtyardHoleToOutline,
  removeCourtyardHoleFromOutline,
  tryAddCourtyardHoleToLevel,
  applyEaveHeightToLevelEaves,
  applyEaveHeightToFaceEaves,
  getOutlineFootprintAreaM2,
  polygonArea,
  polygonCentroid,
  dist,
  solveMultiLevelEaveHeightConstraints,
  syncPlanesWithEaveHeightConstraints
} from '../../utils/exactRoofingEngine';
import {
  applyRoofStylePreset,
  applyTypologyPresetEdges,
  buildOrderPackViaPipeline,
  buildPresetPipelineState,
  checkRoofAreaSanity,
  computeTruthfulRoofAreaM2,
  createRoofLevelWithSkeleton,
  createRoofPipelineState,
  deletePlanesViaPipeline,
  ensureBom,
  ensureFaces,
  ensureSkeleton,
  runRoofPipelineBuildAsync,
  runTakeoffPlaybook,
  setEdgeMode,
  toggleEdgeGable,
  toggleJunctionGable,
  updatePlanesBatchViaPipeline,
  upsertSinglePlaneViaPipeline
} from '../../utils/roofPipeline';
import {
  assignStandardFlashings,
  detectStaleFlashingAssignments,
  loadFlashingRuleSet,
  normalizeProfileFamily,
  normalizeWindZoneCode,
  resetFlashingRuleSetToSeeds,
  saveFlashingRuleSet
} from '../../utils/flashingRules';
import {
  batchUpdateWallFacetsInPlan,
  deriveRoofOutlineFromWallPlan,
  deriveWallPlanFromRoofLevels,
  ensureUniqueWallFacetIds,
  syncWallPlanWithRoof
} from '../../utils/wallCladdingEngine';
import { evaluateTakeoffCompleteness } from '../../utils/takeoffCompleteness';
import { offcutProfileKeyForFamily } from '../../utils/offcutPlan/config';
import { getCachedOffcutConfig, resolveJobSiteOverride } from '../../utils/offcutPlan/settings';
import { getActiveWallProfiles, WALL_PROFILE_EVENT } from '../../utils/wallProfileLibrary';
import {
  applyProfileToOffcutConfig,
  applyProfileToSheetSpec,
  resolveRoofProfileForJob
} from '../../utils/offcutProfileRuntime';
import {
  requestDeterministicRoofAudit,
  requestRoofLayout,
  requestSheetOrderComparison
} from '../../utils/roofComputeClient';
import type { RoofLayoutResult } from '../../utils/roofComputeTasks';
import { getProjectRoofStorageKey } from '../../utils/roofModelState';
import {
  extractAssignmentFlashingSpecs,
  getDefaultMitreNotes,
  getFlashingKindDisplayLabel,
  getMergedFlashingLibrary,
  saveProfileToSharedFlashingLibrary
} from '../../utils/exactRoofingFlashingBridge';
import {
  computeRoofingPacks,
  convertExactLayoutToRoofFacets
} from '../../utils/exactRoofingBomBridge';
import {
  buildAutoFlashingAssignments,
  DeterministicRoofAuditReport,
  DeterministicRoofPatch,
  normalizeAndVerifyAiRoofOutline
} from '../../utils/exactRoofingAiBridge';
import { ExactRoofingCanvas } from './ExactRoofingCanvas';
import { formatAreaM2 } from '../../ui/measureFormat';
import { MeasureToolbar } from './MeasureToolbar';
import type { MeasureViewTab } from './MeasureToolbar';
import { ExactRoofing3DViewer } from './ExactRoofing3DViewer';
import { ExactRoofingInspectorDrawer } from './ExactRoofingInspectorDrawer';
import { WallPlanWorkspace } from './WallPlanWorkspace';
import { DefinePlaneModal } from './DefinePlaneModal';
import { ImportOutlineModal } from './ImportOutlineModal';
import { OffcutLayoutVisualizer } from './OffcutLayoutVisualizer';
import { RoofingAiCopilotModal } from './RoofingAiCopilotModal';
import { FlashingAssignmentModal } from './FlashingAssignmentModal';
import { ExactRoofingOrderModal } from './ExactRoofingOrderModal';
import { ExactRoofingAiDrawer } from './ExactRoofingAiDrawer';
import { SiteMeasureCheckView } from './SiteMeasureCheckView';
import { RoofLayScreen } from './RoofLayScreen';
import { ContractorFlashingGuide } from './ContractorFlashingGuide';
import { FlashingDesigner } from '../FlashingDesigner';
import { FlashingWorkshop } from '../FlashingWorkshop';
import { FlashingRulesModal } from './FlashingRulesModal';
import { PlanTriageModal } from '../../planTriage/PlanTriageModal';
import { LinzAerialModal } from '../../linzAerial/LinzAerialModal';
import {
  compareAerialVsPlanArea,
  resolveTypologySeedForMetreBody
} from '../../linzAerial/linzGeometry';
import type {
  AerialTypologyTemplate,
  AerialVsPlanComparison
} from '../../linzAerial/types';
import type { AerialConfidenceTier, FootprintClass } from '../../linzAerial/learningTypes';
import type { ImportedEnvelopeModel, ImportedOpeningItem } from '../../planTriage/importToApexMap';
import type { EnvelopeIntent } from '../../planTriage/types';
import { PWAInstallButton } from '../PWAInstallButton';
import { useDeviceDetection } from '../../hooks/useDeviceDetection';
import { useAuth } from '../../contexts/AuthContext';
import { useCompanySettings, useUserPreferences } from '../../hooks/useCompanySettings';
import { hasCustomUserPreferences } from '../../lib/userPreferences';
import { logProjectEvent } from '../../lib/projectsRepository';
import { getQuotesForProject } from '../../utils/projectScoping';
import {
  Box,
  Building2,
  ClipboardCheck,
  Compass,
  Scissors,
  CheckCircle2,
  Save,
  Sparkles,
  Upload,
  Plus,
  Sliders,
  ChevronDown,
  LayoutTemplate,
  Menu,
  ShoppingCart,
  Ruler,
  Maximize2,
  Minimize2,
  Lock,
  Unlock,
  FileImage,
  FileText,
  Package,
  Play,
  Undo2,
  PanelLeft,
  AlertTriangle,
  ArrowLeft,
  ListOrdered,
  Loader2
} from 'lucide-react';

export type ExactRoofingHubTab =
  | 'canvas_plan'
  | 'wall_plan'
  | 'view_3d'
  | 'layout_results'
  | 'roof_lay'
  | 'flashing_workshop'
  | 'measure_check';

interface Props {
  project?: Project;
  projects?: Project[];
  activeQuote?: Quote;
  quotes?: Quote[];
  initialStage?: RoofLifecycleStage;
  onSelectProject?: (projectId: string) => void;
  activeMemberName?: string;
  embedded?: boolean;
  initialTab?: ExactRoofingHubTab;
  initialWorkshopView?: 'library' | 'orders';
  onSaveToProject?: (
    planes: RoofPlane[],
    layout?: LayoutResult,
    flashingAssignments?: RoofFlashingAssignment[],
    snapshot?: ExactRoofModelSnapshot
  ) => void;
  onUpdateProject?: (project: Project) => void;
  onUpdateQuote?: (quote: Quote) => void;
  onPushBomToQuote?: (opts: {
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
  onOpenFlashingOrders?: () => void;
  onOpenMobileMenu?: () => void;
  onBackToJob?: (projectId: string) => void;
  initialIntakeMode?: 'aerial' | 'plan_triage' | null;
  onClearInitialIntakeMode?: () => void;
  isHostActive?: boolean;
}

interface SavedRoofState {
  selectedPreset: RoofOutlinePresetKey;
  outline: RoofOutline;
  skeleton: SkeletonLine[];
  planes: RoofPlane[];
  levels?: RoofLevel[];
  activeLevelId?: string;
  startPlaneId: string | null;
  siteOverride?: OffcutSiteOverride;
  assets?: RoofAsset[];
  pitchBreaks?: PitchBreakLine[];
  flashingAssignments?: RoofFlashingAssignment[];
  flashingConflicts?: FlashingRebuildConflict[];
  stage?: RoofLifecycleStage;
  measureLocked?: boolean;
  installProgress?: RoofInstallProgress;
  planUnderlay?: RoofPlanUnderlay | null;
  wallPlan?: WallPlan | null;
  sheetOrderMode?: SheetOrderMode;
  ventedRidge?: VentedRidgeOption;
  windZoneCode?: WindZoneCode;
  roofProfileFamily?: RoofProfileFamily;
  ruleSetVersion?: number;
  ruleSetCapturedAt?: string;
  ruleSetRevision?: string;
  appliedRulesSnapshot?: FlashingRuleSet;
  outOfScopeLineIds?: string[];
  outOfScopeKinds?: RoofLineFlashingKind[];
  envelopeSnapshot?: EnvelopeSnapshot | null;
  envelopeHistory?: EnvelopeSnapshot[];
}

const DEFAULT_INSTALL_PROGRESS: RoofInstallProgress = {
  customSequencePlaneIds: [],
  stagedPlaneIds: [],
  completedPlaneIds: [],
  completedPieceIds: []
};

function normalizeLevelsFromState(
  outline: RoofOutline,
  skeleton: SkeletonLine[],
  planes: RoofPlane[],
  savedLevels?: RoofLevel[]
): RoofLevel[] {
  if (Array.isArray(savedLevels) && savedLevels.length > 0) {
    return savedLevels;
  }
  const baseZ = outline.edges[0]?.eaveHeightM ?? planes[0]?.eaveHeightM ?? 2.7;
  return [
    {
      id: 'level-1',
      code: 'L1',
      name: 'Main Roof',
      eaveHeightM: +baseZ.toFixed(2),
      outline: {
        ...outline,
        levelId: 'level-1',
        edges: outline.edges.map((e) => ({
          ...e,
          levelId: e.levelId ?? 'level-1',
          ...(e.eaveHeightM !== undefined ? { eaveHeightM: e.eaveHeightM } : {})
        }))
      },
      skeleton: skeleton.map((s) => ({ ...s, levelId: s.levelId ?? 'level-1' }))
    }
  ];
}

function buildFreshStarterRoofState(defaultPitchDeg = 22.5): SavedRoofState {
  const initPipe = buildPresetPipelineState('rectangle_14x10', defaultPitchDeg);
  const initLvl = initPipe.levels[0];
  const initPlanes = initPipe.planes.map((p, idx) => ({
    ...p,
    underlapSide: idx % 2 === 0 ? ('left' as const) : ('right' as const),
    name:
      idx === 0
        ? 'South Slope (14 m)'
        : idx === 1
        ? 'East Hip (10 m)'
        : idx === 2
        ? 'North Slope (14 m)'
        : 'West Hip (10 m)'
  }));

  return {
    selectedPreset: 'rectangle_14x10',
    outline: initLvl.outline,
    skeleton: initLvl.skeleton,
    planes: initPlanes,
    levels: initPipe.levels,
    activeLevelId: 'level-1',
    startPlaneId: null,
    assets: [],
    pitchBreaks: [],
    flashingAssignments: [],
    stage: 'measuring',
    measureLocked: false,
    installProgress: DEFAULT_INSTALL_PROGRESS,
    planUnderlay: null,
    wallPlan: null,
    envelopeSnapshot: null,
    envelopeHistory: []
  };
}

function isRoofCanvasEmpty(planes: RoofPlane[], levels: RoofLevel[]): boolean {
  return planes.length === 0 && levels.every((lvl) => lvl.outline.points.length === 0);
}

function buildBlankStarterRoofState(defaultPitchDeg = 22.5): SavedRoofState {
  const starter = buildFreshStarterRoofState(defaultPitchDeg);
  const blankOutline: RoofOutline = {
    id: `roof-${Date.now()}`,
    levelId: 'level-1',
    points: [],
    edges: []
  };
  const blankLevel: RoofLevel = {
    id: 'level-1',
    code: 'L1',
    name: 'Main Roof',
    eaveHeightM: 2.7,
    outline: blankOutline,
    skeleton: []
  };
  return {
    ...starter,
    selectedPreset: 'custom',
    outline: blankOutline,
    skeleton: [],
    planes: [],
    levels: [blankLevel],
    activeLevelId: 'level-1',
    startPlaneId: null,
    assets: [],
    pitchBreaks: [],
    flashingAssignments: [],
    stage: 'measuring',
    measureLocked: false,
    envelopeSnapshot: null,
    envelopeHistory: []
  };
}

function getInitialRoofState(
  projectId?: string,
  defaultPitchDeg = 22.5,
  clearedAt?: string
): SavedRoofState {
  try {
    const raw = localStorage.getItem(getProjectRoofStorageKey(projectId));
    if (raw) {
      const parsed = JSON.parse(raw) as SavedRoofState;
      if (parsed && parsed.outline && Array.isArray(parsed.planes)) {
        return parsed;
      }
    }
  } catch {
    // ignore storage parse failure
  }

  return clearedAt
    ? buildBlankStarterRoofState(defaultPitchDeg)
    : buildFreshStarterRoofState(defaultPitchDeg);
}

export const ExactRoofingHub: React.FC<Props> = ({
  project,
  projects = [],
  activeQuote,
  quotes = [],
  initialStage,
  onSelectProject,
  activeMemberName,
  embedded = false,
  initialTab = 'canvas_plan',
  initialWorkshopView = 'library',
  onSaveToProject,
  onUpdateProject,
  onUpdateQuote,
  onPushBomToQuote,
  onOpenFlashingOrders,
  onOpenMobileMenu,
  onBackToJob,
  initialIntakeMode = null,
  onClearInitialIntakeMode,
  isHostActive = true
}) => {
  const { isMobile } = useDeviceDetection();
  const reduced = useReducedMotion();
  const isHostActiveRef = useRef(isHostActive);
  isHostActiveRef.current = isHostActive;
  const [recomputeSeq, setRecomputeSeq] = useState<number>(0);
  const { supabaseUser, profile } = useAuth();
  const companySettings = useCompanySettings();
  const userPrefs = useUserPreferences();
  const hasCustomUserPrefs = hasCustomUserPreferences(supabaseUser?.id || profile?.id);
  const configuredDefaultPitchDeg = hasCustomUserPrefs
    ? userPrefs.defaultPitchDeg
    : companySettings.geometryDefaults.defaultPitchDeg;
  const projectScopedQuotes = useMemo(
    () => (project ? getQuotesForProject(quotes, project) : quotes),
    [quotes, project]
  );
  const [initialState] = useState<SavedRoofState>(() =>
    getInitialRoofState(project?.id, configuredDefaultPitchDeg, project?.roofModelClearedAt)
  );
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  // 0. Project Lifecycle Stage ('quoting' | 'measuring' | 'installing') & Lock State
  const initialMeasureLockedVal = Boolean(
    project?.roofPlanModel?.measureLocked ||
      activeQuote?.roofPlanModel?.measureLocked ||
      initialState.measureLocked
  );
  const resolvedInitialStage: RoofLifecycleStage =
    initialStage ||
    activeQuote?.roofPlanModel?.stage ||
    project?.roofPlanModel?.stage ||
    (project?.roofPlanModel?.measureLocked ? 'installing' : undefined) ||
    initialState.stage ||
    'measuring';
  const resolveDefaultTabForStage = (
    stage: RoofLifecycleStage,
    locked: boolean
  ): ExactRoofingHubTab => {
    if (stage === 'installing' || locked) return 'layout_results';
    if (stage === 'measuring') return 'measure_check';
    return 'canvas_plan';
  };

  const [lifecycleStage, setLifecycleStage] = useState<RoofLifecycleStage>(resolvedInitialStage);
  const [measureLocked, setMeasureLocked] = useState<boolean>(initialMeasureLockedVal);
  const [installProgress, setInstallProgress] = useState<RoofInstallProgress>(
    project?.roofPlanModel?.installProgress ||
      activeQuote?.roofPlanModel?.installProgress ||
      initialState.installProgress ||
      DEFAULT_INSTALL_PROGRESS
  );

  // 1. Outline, Levels & Preset State
  const [selectedPreset, setSelectedPreset] = useState<RoofOutlinePresetKey>(
    initialState.selectedPreset
  );
  const [levels, setLevels] = useState<RoofLevel[]>(() =>
    normalizeLevelsFromState(
      initialState.outline,
      initialState.skeleton,
      initialState.planes,
      initialState.levels
    )
  );
  const [activeLevelId, setActiveLevelId] = useState<string>(() => {
    if (initialState.activeLevelId) return initialState.activeLevelId;
    if (initialState.levels && initialState.levels.length > 1) return 'all';
    return initialState.levels?.[0]?.id || 'level-1';
  });
  const [outline, setOutline] = useState<RoofOutline>(initialState.outline);

  // 2. Roof Lines State
  const [skeleton, setSkeleton] = useState<SkeletonLine[]>(initialState.skeleton);

  // 3. Defined Roof Areas (Planes) State
  const [planes, setPlanes] = useState<RoofPlane[]>(initialState.planes);

  // 3B. Extra Roof Assets (Skylights, Chimneys, Dormers) & Pitch Break Lines
  const [assets, setAssets] = useState<RoofAsset[]>(initialState.assets || []);
  const [pitchBreaks, setPitchBreaks] = useState<PitchBreakLine[]>(initialState.pitchBreaks || []);
  const [flashingAssignments, setFlashingAssignments] = useState<RoofFlashingAssignment[]>(
    initialState.flashingAssignments || []
  );
  const [planUnderlay, setPlanUnderlay] = useState<RoofPlanUnderlay | null>(
    project?.roofPlanModel?.planUnderlay ||
      activeQuote?.roofPlanModel?.planUnderlay ||
      initialState.planUnderlay ||
      null
  );
  const [wallPlan, setWallPlan] = useState<WallPlan | null>(() => {
    const seed =
      project?.roofPlanModel?.wallPlan ||
      activeQuote?.roofPlanModel?.wallPlan ||
      initialState.wallPlan ||
      null;
    if (!seed) return null;
    return { ...seed, facets: ensureUniqueWallFacetIds(seed.facets || []) };
  });
  const [frozenOrderPack, setFrozenOrderPack] = useState<OrderPack | null>(
    project?.roofPlanModel?.orderPack || activeQuote?.roofPlanModel?.orderPack || null
  );
  const [envelopeSnapshot, setEnvelopeSnapshot] = useState<EnvelopeSnapshot | null>(
    activeQuote?.roofPlanModel?.envelopeSnapshot ??
      project?.roofPlanModel?.envelopeSnapshot ??
      initialState.envelopeSnapshot ??
      null
  );
  const [envelopeHistory, setEnvelopeHistory] = useState<EnvelopeSnapshot[]>(
    activeQuote?.roofPlanModel?.envelopeHistory ??
      project?.roofPlanModel?.envelopeHistory ??
      initialState.envelopeHistory ??
      []
  );
  const [sheetOrderMode, setSheetOrderMode] = useState<SheetOrderMode>(
    activeQuote?.roofPlanModel?.sheetOrderMode ||
      project?.roofPlanModel?.sheetOrderMode ||
      initialState.sheetOrderMode ||
      'practical'
  );
  const [ruleSet, setRuleSet] = useState<FlashingRuleSet>(() => loadFlashingRuleSet());
  const [appliedRulesSnapshot, setAppliedRulesSnapshot] = useState<FlashingRuleSet | null>(
    activeQuote?.roofPlanModel?.appliedRulesSnapshot ||
      project?.roofPlanModel?.appliedRulesSnapshot ||
      initialState.appliedRulesSnapshot ||
      null
  );
  const [ruleSetVersion, setRuleSetVersion] = useState<number | undefined>(
    activeQuote?.roofPlanModel?.ruleSetVersion ??
      project?.roofPlanModel?.ruleSetVersion ??
      initialState.ruleSetVersion
  );
  const [ruleSetCapturedAt, setRuleSetCapturedAt] = useState<string | undefined>(
    activeQuote?.roofPlanModel?.ruleSetCapturedAt ||
      project?.roofPlanModel?.ruleSetCapturedAt ||
      initialState.ruleSetCapturedAt
  );
  const [ruleSetRevision, setRuleSetRevision] = useState<string | undefined>(
    activeQuote?.roofPlanModel?.ruleSetRevision ||
      project?.roofPlanModel?.ruleSetRevision ||
      initialState.ruleSetRevision
  );
  const [windZoneCode, setWindZoneCode] = useState<WindZoneCode>(() =>
    normalizeWindZoneCode(
      activeQuote?.roofPlanModel?.windZoneCode ||
        project?.roofPlanModel?.windZoneCode ||
        initialState.windZoneCode ||
        project?.windZone
    )
  );
  const [roofProfileFamily, setRoofProfileFamily] = useState<Exclude<RoofProfileFamily, '*'>>(() =>
    normalizeProfileFamily(
      activeQuote?.roofPlanModel?.roofProfileFamily ||
        project?.roofPlanModel?.roofProfileFamily ||
        initialState.roofProfileFamily ||
        project?.profile
    )
  );
  const [ventedRidge, setVentedRidge] = useState<VentedRidgeOption>(
    activeQuote?.roofPlanModel?.ventedRidge ||
      project?.roofPlanModel?.ventedRidge ||
      initialState.ventedRidge ||
      'none'
  );
  const [outOfScopeLineIds, setOutOfScopeLineIds] = useState<string[]>(
    activeQuote?.roofPlanModel?.outOfScopeLineIds ||
      project?.roofPlanModel?.outOfScopeLineIds ||
      initialState.outOfScopeLineIds ||
      []
  );
  const [outOfScopeKinds, setOutOfScopeKinds] = useState<RoofLineFlashingKind[]>(
    activeQuote?.roofPlanModel?.outOfScopeKinds ||
      project?.roofPlanModel?.outOfScopeKinds ||
      initialState.outOfScopeKinds ||
      []
  );
  const [isFlashingRulesModalOpen, setIsFlashingRulesModalOpen] = useState<boolean>(false);
  const [selectedWallFacetId, setSelectedWallFacetId] = useState<string | null>(null);
  const [wallSubView, setWallSubView] = useState<'plan' | 'elevation'>('plan');
  const [wallViewKey, setWallViewKey] = useState<number>(0);
  const [wallFilterMode, setWallFilterMode] = useState<WallFilterMode>('all');
  const [openPlanModalSignal, setOpenPlanModalSignal] = useState<number>(0);

  // Selected Roof Area / Asset / PitchBreak + Multi-Select state for cross-view synchronization
  const [selectedPlaneId, setSelectedPlaneId] = useState<string | null>(null);
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);
  const [selectedPitchBreakId, setSelectedPitchBreakId] = useState<string | null>(null);
  const [selectedPlaneIds, setSelectedPlaneIds] = useState<string[]>([]);
  const [selectedEdgeIds, setSelectedEdgeIds] = useState<string[]>([]);
  const [selectedSkeletonLineIds, setSelectedSkeletonLineIds] = useState<string[]>([]);
  const [selectedWallFacetIds, setSelectedWallFacetIds] = useState<string[]>([]);
  const [isFacesDirty, setIsFacesDirty] = useState<boolean>(false);
  const [presetPickState, setPresetPickState] = useState<
    | null
    | { mode: 'gable_barges'; pickedEdgeIds: string[]; levelId: string }
    | { mode: 'mono_low_eave'; levelId: string }
  >(null);
  const [isMobileToolsOpen, setIsMobileToolsOpen] = useState<boolean>(false);
  const [isInstallViewsOpen, setIsInstallViewsOpen] = useState<boolean>(false);
  const installViewsRef = useRef<HTMLDivElement>(null);
  const [flashingConflicts, setFlashingConflicts] = useState<FlashingRebuildConflict[]>(
    project?.roofPlanModel?.flashingConflicts ||
      activeQuote?.roofPlanModel?.flashingConflicts ||
      initialState.flashingConflicts ||
      []
  );

  // 15-step Undo History for CAD & batch mutations (clears on project switch/reset)
  interface RoofUndoSnapshot {
    levels: RoofLevel[];
    activeLevelId: string;
    outline: RoofOutline;
    skeleton: SkeletonLine[];
    planes: RoofPlane[];
    wallPlan: WallPlan | null;
    flashingAssignments: RoofFlashingAssignment[];
    flashingConflicts: FlashingRebuildConflict[];
  }
  const undoStackRef = useRef<RoofUndoSnapshot[]>([]);
  const [canUndo, setCanUndo] = useState<boolean>(false);
  const clearMultiSelections = () => {
    setSelectedPlaneIds([]);
    setSelectedEdgeIds([]);
    setSelectedSkeletonLineIds([]);
    setSelectedWallFacetIds([]);
  };
  const resetUndoHistory = () => {
    undoStackRef.current = [];
    setCanUndo(false);
  };

  // Start Edge / Plane ID for natural laying installation sequence
  const [startPlaneId, setStartPlaneId] = useState<string | null>(initialState.startPlaneId);
  const [siteOverride, setSiteOverride] = useState<OffcutSiteOverride | undefined>(() =>
    resolveJobSiteOverride({
      snapshotOverride:
        activeQuote?.roofPlanModel?.siteOverride || project?.roofPlanModel?.siteOverride,
      storedOverride: initialState.siteOverride,
      projectOverride: project?.siteOverride
    })
  );

  // The supplier/profile library drives the roof sheet spec and offcut rules.
  // An edit in the library fires this event so the plan rebuilds with the new values.
  const [profileLibraryVersion, setProfileLibraryVersion] = useState(0);
  useEffect(() => {
    const sync = () => setProfileLibraryVersion((v) => v + 1);
    window.addEventListener(WALL_PROFILE_EVENT, sync);
    return () => window.removeEventListener(WALL_PROFILE_EVENT, sync);
  }, []);
  const activeRoofProfile = useMemo(
    () =>
      resolveRoofProfileForJob(
        roofProfileFamily,
        (project as { profile?: string } | null | undefined)?.profile,
        getActiveWallProfiles()
      ),
    [roofProfileFamily, project, profileLibraryVersion]
  );
  const roofOffcutConfig = useMemo(
    () =>
      applyProfileToOffcutConfig(
        getCachedOffcutConfig(),
        activeRoofProfile,
        roofProfileFamily
      ),
    [activeRoofProfile, roofProfileFamily, profileLibraryVersion]
  );

  // 4. Sheet Specification State (base values; the active profile wins)
  const [baseSheetSpec] = useState<SheetSpec>({ ...DEFAULT_ROOF_SHEET_SPEC });
  const sheetSpec = useMemo(
    () => applyProfileToSheetSpec(baseSheetSpec, activeRoofProfile),
    [baseSheetSpec, activeRoofProfile]
  );

  // 5. Active View Mode (Mode-Pure Home: Quote -> Plan · Measure -> Checklist · Install -> Packs)
  const [activeTab, setActiveTab] = useState<ExactRoofingHubTab>(() =>
    initialTab !== 'canvas_plan'
      ? initialTab
      : resolveDefaultTabForStage(resolvedInitialStage, initialMeasureLockedVal)
  );
  const [flashingWorkshopView, setFlashingWorkshopView] = useState<'library' | 'orders'>(initialWorkshopView);

  const prevInitialTabPropRef = useRef<ExactRoofingHubTab>(initialTab);
  useEffect(() => {
    if (prevInitialTabPropRef.current !== initialTab) {
      prevInitialTabPropRef.current = initialTab;
      setActiveTab(initialTab);
    }
  }, [initialTab]);

  useEffect(() => {
    setFlashingWorkshopView(initialWorkshopView);
  }, [initialWorkshopView]);

  // 6. Desktop Persistent Docks & Inspector Drawer State (Open on Desktop except Install Pack home)
  const [isToolsDockOpen, setIsToolsDockOpen] = useState<boolean>(
    () => !isMobile && resolvedInitialStage !== 'installing'
  );
  const [isInspectorOpen, setIsInspectorOpen] = useState<boolean>(
    () => !isMobile && resolvedInitialStage !== 'installing'
  );
  const [isMeasureExpanded, setIsMeasureExpanded] = useState<boolean>(false);
  const [isMeasureInspectorOpen, setIsMeasureInspectorOpen] = useState<boolean>(false);
  const [isPresetsExpanded, setIsPresetsExpanded] = useState<boolean>(false);

  // Sync default dock/inspector state when crossing mobile/desktop breakpoint
  useEffect(() => {
    setIsInspectorOpen(!isMobile && lifecycleStage !== 'installing');
    setIsToolsDockOpen(!isMobile && lifecycleStage !== 'installing');
  }, [isMobile]);

  // 7. Templates & Mobile Hub Popout Dropdowns
  const [isTemplateDropdownOpen, setIsTemplateDropdownOpen] = useState<boolean>(false);
  const templateDropdownRef = useRef<HTMLDivElement>(null);
  const [isMobileHubMenuOpen, setIsMobileHubMenuOpen] = useState<boolean>(false);
  const mobileHubMenuRef = useRef<HTMLDivElement>(null);

  // 8. Modals, AI Drawer & Notices
  const [selectedEdgeForPlane, setSelectedEdgeForPlane] = useState<PlanEdge | null>(null);
  const [isImportModalOpen, setIsImportModalOpen] = useState<boolean>(false);
  const [isPlanTriageOpen, setIsPlanTriageOpen] = useState<boolean>(false);
  const [isAerialModalOpen, setIsAerialModalOpen] = useState<boolean>(false);
  const [isAiCopilotOpen, setIsAiCopilotOpen] = useState<boolean>(false);
  const [isAiDrawerOpen, setIsAiDrawerOpen] = useState<boolean>(false);
  const [activeFlashingLineId, setActiveFlashingLineId] = useState<string | null>(null);
  const [isOrderModalOpen, setIsOrderModalOpen] = useState<boolean>(false);
  const [orderModalTab, setOrderModalTab] = useState<'orders' | 'order_pack' | 'quote' | undefined>(undefined);
  const [pendingWallPlanForRoof, setPendingWallPlanForRoof] = useState<WallPlan | null>(null);
  const [isMeasureLockGateOpen, setIsMeasureLockGateOpen] = useState<boolean>(false);
  const [pendingPlanOverwriteCheck, setPendingPlanOverwriteCheck] = useState<{
    imported: ImportedEnvelopeModel;
    intent?: EnvelopeIntent;
    options?: {
      runTakeoff?: boolean;
      sourceName?: string;
      driveFileId?: string;
      driveWebViewLink?: string;
      driveUploadWarning?: string;
    };
    comparison: AerialVsPlanComparison;
  } | null>(null);
  const [libraryVersion, setLibraryVersion] = useState<number>(0);
  const [workshopInitialProfileId, setWorkshopInitialProfileId] = useState<string | null>(null);
  const [lastAssignedLineId, setLastAssignedLineId] = useState<string | null>(null);
  const [drawingSuiteSession, setDrawingSuiteSession] = useState<{
    line: AssignableRoofLine;
    seedProfileId: string | null;
    key: number;
  } | null>(null);
  const [layoutResult, setLayoutResult] = useState<LayoutResult | null>(null);
  const layoutResultRef = useRef<LayoutResult | null>(null);
  layoutResultRef.current = layoutResult;
  const layoutStaleRef = useRef(true);
  const layoutSeqRef = useRef(0);
  const layoutTimerRef = useRef<number | null>(null);
  const [layoutComputing, setLayoutComputing] = useState(false);
  const [layoutError, setLayoutError] = useState<string | null>(null);
  const [sheetOrderComparison, setSheetOrderComparison] = useState<
    SheetOrderComparisonSummary | undefined
  >(undefined);
  const comparisonSeqRef = useRef(0);
  const [auditComputing, setAuditComputing] = useState(false);
  const [deterministicAuditReport, setDeterministicAuditReport] = useState<
    DeterministicRoofAuditReport | undefined
  >(undefined);
  const [isSaving, setIsSaving] = useState(false);
  const [isTakeoffRunning, setIsTakeoffRunning] = useState(false);
  const auditSeqRef = useRef(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingAutoLinesConfirm, setPendingAutoLinesConfirm] = useState<{
    targetIds: string[];
    existingLineCount: number;
    existingPlaneCount: number;
  } | null>(null);
  const pipelineBuildAbortRef = useRef<AbortController | null>(null);
  const [pipelineBuildStatus, setPipelineBuildStatus] = useState<{
    label: string;
    pct: number;
  } | null>(null);

  useEffect(() => {
    return () => {
      pipelineBuildAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (initialIntakeMode === 'aerial') {
      setIsAerialModalOpen(true);
      onClearInitialIntakeMode?.();
    } else if (initialIntakeMode === 'plan_triage') {
      setIsPlanTriageOpen(true);
      onClearInitialIntakeMode?.();
    }
  }, [initialIntakeMode, onClearInitialIntakeMode]);

  // Hydrate saved snapshot whenever the scoped Project or Quote switches
  const lastHydratedKeyRef = useRef<string>('');
  const skipNextPersistenceRef = useRef(false);
  const lastEmittedModelUpdatedAtRef = useRef<string | undefined>(undefined);
  const roofPersistTimerRef = useRef<number | null>(null);
  const pendingRoofPersistRef = useRef<{ key: string; payload: SavedRoofState } | null>(null);
  const flushRoofPersistRef = useRef<() => void>(() => undefined);
  flushRoofPersistRef.current = () => {
    if (roofPersistTimerRef.current !== null) {
      window.clearTimeout(roofPersistTimerRef.current);
      roofPersistTimerRef.current = null;
    }
    const pending = pendingRoofPersistRef.current;
    pendingRoofPersistRef.current = null;
    if (!pending) return;
    try {
      localStorage.setItem(pending.key, JSON.stringify(pending.payload));
    } catch {
      // ignore quota error
    }
  };
  useEffect(() => {
    const flushOnHide = () => flushRoofPersistRef.current();
    window.addEventListener('pagehide', flushOnHide);
    window.addEventListener('beforeunload', flushOnHide);
    return () => {
      window.removeEventListener('pagehide', flushOnHide);
      window.removeEventListener('beforeunload', flushOnHide);
      flushRoofPersistRef.current();
    };
  }, []);
  useEffect(() => {
    const entityKey = `${project?.id || 'none'}::${activeQuote?.id || 'none'}`;
    if (lastHydratedKeyRef.current === entityKey) return;
    lastHydratedKeyRef.current = entityKey;
    // Do not save the previous job's state under the new job's storage key.
    skipNextPersistenceRef.current = true;
    layoutStaleRef.current = true;
    layoutSeqRef.current += 1;
    comparisonSeqRef.current += 1;
    auditSeqRef.current += 1;
    setLayoutResult(null);
    layoutResultRef.current = null;
    setLayoutComputing(false);
    setLayoutError(null);
    setSheetOrderComparison(undefined);
    setDeterministicAuditReport(undefined);
    setAuditComputing(false);
    clearMultiSelections();
    resetUndoHistory();

    const snap = activeQuote?.roofPlanModel || project?.roofPlanModel;
    if (snap && snap.outline && Array.isArray(snap.planes)) {
      if (snap.selectedPreset) setSelectedPreset(snap.selectedPreset);
      const nextLevels = normalizeLevelsFromState(
        snap.outline,
        snap.skeleton || [],
        snap.planes,
        snap.levels
      );
      const nextActiveLvl =
        snap.activeLevelId || (nextLevels.length > 1 ? 'all' : nextLevels[0]?.id || 'level-1');
      const targetLvl =
        nextLevels.find((l) => l.id === nextActiveLvl) || nextLevels[0];
      setLevels(nextLevels);
      setActiveLevelId(nextActiveLvl);
      setOutline(targetLvl?.outline || snap.outline);
      setSkeleton(targetLvl?.skeleton || snap.skeleton || []);
      setPlanes(snap.planes);
      setStartPlaneId(snap.startPlaneId || null);
      setSiteOverride(
        resolveJobSiteOverride({
          snapshotOverride: snap.siteOverride,
          projectOverride: project?.siteOverride
        })
      );
      setAssets(Array.isArray(snap.assets) ? snap.assets : []);
      setPitchBreaks(Array.isArray(snap.pitchBreaks) ? snap.pitchBreaks : []);
      setFlashingAssignments(Array.isArray(snap.flashingAssignments) ? snap.flashingAssignments : []);
      setFlashingConflicts(Array.isArray(snap.flashingConflicts) ? snap.flashingConflicts : []);
      setPlanUnderlay(snap.planUnderlay || null);
      setWallPlan(
        snap.wallPlan
          ? { ...snap.wallPlan, facets: ensureUniqueWallFacetIds(snap.wallPlan.facets || []) }
          : null
      );
      setFrozenOrderPack(snap.orderPack || null);
      setMeasureLocked(Boolean(snap.measureLocked));
      const hydratedHistory = Array.isArray(snap.envelopeHistory) ? snap.envelopeHistory : [];
      let hydratedEnvelope: EnvelopeSnapshot | null = snap.envelopeSnapshot ?? null;
      if (!hydratedEnvelope && snap.measureLocked && snap.orderPack && snap.bom) {
        try {
          hydratedEnvelope = buildEnvelopeSnapshot({
            revision: getNextEnvelopeRevision(null, hydratedHistory),
            kind: 'measured',
            model: snap,
            bom: snap.bom,
            orderPack: snap.orderPack,
            areaSanity: checkRoofAreaSanity(nextLevels, snap.planes)
          });
        } catch {
          hydratedEnvelope = null;
        }
      }
      setEnvelopeSnapshot(hydratedEnvelope);
      setEnvelopeHistory(hydratedHistory);
      setSheetOrderMode(snap.sheetOrderMode || 'practical');
      setInstallProgress(snap.installProgress || DEFAULT_INSTALL_PROGRESS);
      setAppliedRulesSnapshot(snap.appliedRulesSnapshot || null);
      setRuleSetVersion(snap.ruleSetVersion);
      setRuleSetCapturedAt(snap.ruleSetCapturedAt);
      setRuleSetRevision(snap.ruleSetRevision);
      setWindZoneCode(normalizeWindZoneCode(snap.windZoneCode || project?.windZone));
      setRoofProfileFamily(normalizeProfileFamily(snap.roofProfileFamily || project?.profile));
      setVentedRidge(snap.ventedRidge || 'none');
      setOutOfScopeLineIds(snap.outOfScopeLineIds || []);
      setOutOfScopeKinds(snap.outOfScopeKinds || []);
      const hydratedStage: RoofLifecycleStage = initialStage
        ? initialStage
        : snap.stage
        ? snap.stage
        : snap.measureLocked
        ? 'installing'
        : 'measuring';
      setLifecycleStage(hydratedStage);
      if (snap.measureLocked || hydratedStage === 'installing') {
        setActiveTab('layout_results');
      } else if (initialTab === 'canvas_plan') {
        setActiveTab(resolveDefaultTabForStage(hydratedStage, Boolean(snap.measureLocked)));
      }
    } else {
      const fresh = getInitialRoofState(
        project?.id,
        configuredDefaultPitchDeg,
        project?.roofModelClearedAt
      );
      const nextLevels = normalizeLevelsFromState(
        fresh.outline,
        fresh.skeleton || [],
        fresh.planes,
        fresh.levels
      );
      const nextActiveLvl =
        fresh.activeLevelId || (nextLevels.length > 1 ? 'all' : nextLevels[0]?.id || 'level-1');
      const targetLvl = nextLevels.find((l) => l.id === nextActiveLvl) || nextLevels[0];

      setSelectedPreset(fresh.selectedPreset);
      setLevels(nextLevels);
      setActiveLevelId(nextActiveLvl);
      setOutline(targetLvl?.outline || fresh.outline);
      setSkeleton(targetLvl?.skeleton || fresh.skeleton || []);
      setPlanes(fresh.planes);
      setStartPlaneId(fresh.startPlaneId || null);
      setSiteOverride(
        resolveJobSiteOverride({
          storedOverride: fresh.siteOverride,
          projectOverride: project?.siteOverride
        })
      );
      setAssets(Array.isArray(fresh.assets) ? fresh.assets : []);
      setPitchBreaks(Array.isArray(fresh.pitchBreaks) ? fresh.pitchBreaks : []);
      setFlashingAssignments(Array.isArray(fresh.flashingAssignments) ? fresh.flashingAssignments : []);
      setFlashingConflicts(Array.isArray(fresh.flashingConflicts) ? fresh.flashingConflicts : []);
      setPlanUnderlay(fresh.planUnderlay || null);
      setWallPlan(
        fresh.wallPlan
          ? { ...fresh.wallPlan, facets: ensureUniqueWallFacetIds(fresh.wallPlan.facets || []) }
          : null
      );
      setFrozenOrderPack(null);
      setMeasureLocked(Boolean(fresh.measureLocked));
      setEnvelopeSnapshot(fresh.envelopeSnapshot ?? null);
      setEnvelopeHistory(Array.isArray(fresh.envelopeHistory) ? fresh.envelopeHistory : []);
      setSheetOrderMode(fresh.sheetOrderMode || 'practical');
      setInstallProgress(fresh.installProgress || DEFAULT_INSTALL_PROGRESS);
      setAppliedRulesSnapshot(fresh.appliedRulesSnapshot || null);
      setRuleSetVersion(fresh.ruleSetVersion);
      setRuleSetCapturedAt(fresh.ruleSetCapturedAt);
      setRuleSetRevision(fresh.ruleSetRevision);
      setWindZoneCode(normalizeWindZoneCode(fresh.windZoneCode || project?.windZone));
      setRoofProfileFamily(normalizeProfileFamily(fresh.roofProfileFamily || project?.profile));
      setVentedRidge(fresh.ventedRidge || 'none');
      setOutOfScopeLineIds(fresh.outOfScopeLineIds || []);
      setOutOfScopeKinds(fresh.outOfScopeKinds || []);

      const nextStage: RoofLifecycleStage = initialStage || fresh.stage || 'measuring';
      setLifecycleStage(nextStage);
      if (initialTab === 'canvas_plan') {
        setActiveTab(resolveDefaultTabForStage(nextStage, Boolean(fresh.measureLocked)));
      }
    }
  }, [project?.id, activeQuote?.id, initialStage]);

  // Sync external updates (e.g. FlashingsStreamShell / MCP recompute) while ExactRoofingHub stays mounted hidden
  useEffect(() => {
    const entityKey = `${project?.id || 'none'}::${activeQuote?.id || 'none'}`;
    if (lastHydratedKeyRef.current !== entityKey) return;
    const snap = activeQuote?.roofPlanModel || project?.roofPlanModel;
    if (!snap?.lastUpdatedAt) return;
    if (snap.lastUpdatedAt === lastEmittedModelUpdatedAtRef.current) return;
    lastEmittedModelUpdatedAtRef.current = snap.lastUpdatedAt;

    if (Array.isArray(snap.flashingAssignments)) {
      setFlashingAssignments(snap.flashingAssignments);
    }
    if (Array.isArray(snap.flashingConflicts)) {
      setFlashingConflicts(snap.flashingConflicts);
    }
    if (Array.isArray(snap.outOfScopeLineIds)) {
      setOutOfScopeLineIds(snap.outOfScopeLineIds);
    }
    if (Array.isArray(snap.outOfScopeKinds)) {
      setOutOfScopeKinds(snap.outOfScopeKinds);
    }
    if (snap.orderPack !== undefined) {
      setFrozenOrderPack(snap.orderPack || null);
    }
    setRecomputeSeq((s) => s + 1);
  }, [
    project?.id,
    activeQuote?.id,
    project?.roofPlanModel,
    activeQuote?.roofPlanModel
  ]);

  // Persist offline working roof state cleanly to per-project localStorage
  useEffect(() => {
    const entityKey = `${project?.id || 'none'}::${activeQuote?.id || 'none'}`;
    if (lastHydratedKeyRef.current !== entityKey) return;
    if (skipNextPersistenceRef.current) {
      skipNextPersistenceRef.current = false;
      return;
    }
    // A cleared job stays blank. Do not save the empty starter again.
    if (project?.roofModelClearedAt && isRoofCanvasEmpty(planes, levels)) return;
    try {
      const payload: SavedRoofState = {
        selectedPreset,
        outline,
        skeleton,
        planes,
        levels,
        activeLevelId,
        startPlaneId,
        siteOverride,
        assets,
        pitchBreaks,
        flashingAssignments,
        flashingConflicts,
        stage: lifecycleStage,
        measureLocked,
        installProgress,
        planUnderlay,
        wallPlan,
        sheetOrderMode,
        ventedRidge,
        windZoneCode,
        roofProfileFamily,
        ruleSetVersion,
        ruleSetCapturedAt,
        ruleSetRevision,
        appliedRulesSnapshot: appliedRulesSnapshot || undefined,
        outOfScopeLineIds,
        outOfScopeKinds,
        envelopeSnapshot,
        envelopeHistory
      };
      const storageKey = getProjectRoofStorageKey(project?.id);
      const previousPending = pendingRoofPersistRef.current;
      if (previousPending && previousPending.key !== storageKey) {
        flushRoofPersistRef.current();
      }
      pendingRoofPersistRef.current = { key: storageKey, payload };
      if (roofPersistTimerRef.current !== null) {
        window.clearTimeout(roofPersistTimerRef.current);
      }
      roofPersistTimerRef.current = window.setTimeout(() => {
        roofPersistTimerRef.current = null;
        flushRoofPersistRef.current();
      }, 450);
    } catch {
      // ignore quota error
    }
  }, [
    project?.id,
    project?.roofModelClearedAt,
    activeQuote?.id,
    selectedPreset,
    outline,
    skeleton,
    planes,
    levels,
    activeLevelId,
    startPlaneId,
    siteOverride,
    assets,
    pitchBreaks,
    flashingAssignments,
    flashingConflicts,
    lifecycleStage,
    measureLocked,
    installProgress,
    planUnderlay,
    wallPlan,
    sheetOrderMode,
    ventedRidge,
    windZoneCode,
    roofProfileFamily,
    ruleSetVersion,
    ruleSetCapturedAt,
    ruleSetRevision,
    appliedRulesSnapshot,
    outOfScopeLineIds,
    outOfScopeKinds,
    envelopeSnapshot,
    envelopeHistory
  ]);

  // Close dropdowns on outside click
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        templateDropdownRef.current &&
        !templateDropdownRef.current.contains(event.target as Node)
      ) {
        setIsTemplateDropdownOpen(false);
      }
      if (
        mobileHubMenuRef.current &&
        !mobileHubMenuRef.current.contains(event.target as Node)
      ) {
        setIsMobileHubMenuOpen(false);
      }
      if (
        installViewsRef.current &&
        !installViewsRef.current.contains(event.target as Node)
      ) {
        setIsInstallViewsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const focusedLevel = useMemo(
    () => levels.find((l) => l.id === activeLevelId) || levels[0],
    [levels, activeLevelId]
  );

  const findLevelForEdge = (edgeId: string): RoofLevel => {
    return (
      levels.find((l) => getAllOutlineEdges(l.outline).some((e) => e.id === edgeId)) ||
      focusedLevel
    );
  };

  const commitRecomputedGeometry = (params: {
    levels: RoofLevel[];
    planes: RoofPlane[];
    focusLevelId?: string;
    wallPlan?: WallPlan | null;
    assets?: RoofAsset[];
    pitchBreaks?: PitchBreakLine[];
    flashingAssignments?: RoofFlashingAssignment[];
    previousFlashingConflicts?: FlashingRebuildConflict[];
    resetUnpinnedToLevelDefault?: boolean;
    isFacesDirty?: boolean;
    skipLayout?: boolean;
    skipBom?: boolean;
  }) => {
    const res = recomputeRoofModelState({
      levels: params.levels,
      planes: params.planes,
      assets: params.assets ?? assets,
      pitchBreaks: params.pitchBreaks ?? pitchBreaks,
      flashingAssignments: params.flashingAssignments ?? flashingAssignments,
      previousFlashingConflicts: params.previousFlashingConflicts ?? flashingConflicts,
      wallPlan: params.wallPlan !== undefined ? params.wallPlan : wallPlan,
      sheetSpec,
      sheetOrderMode,
      startPlaneId,
      siteOverride,
      offcutConfig: roofOffcutConfig,
      offcutProfileKey: offcutProfileKeyForFamily(roofProfileFamily),
      outOfScopeLineIds,
      outOfScopeKinds,
      flashingContext: flashingRuleContext,
      flashingRuleSet: effectiveRuleSet,
      libraryProfiles,
      project,
      roofProfileFamily,
      ventedRidge,
      windZone: windZoneCode,
      resetUnpinnedToLevelDefault: params.resetUnpinnedToLevelDefault,
      isFacesDirty: params.isFacesDirty,
      skipLayout: params.skipLayout ?? true,
      skipBom: params.skipBom ?? true,
      measureLocked
    });

    const focusId = params.focusLevelId ?? activeLevelId;
    const focusLvl = res.levels.find((l) => l.id === focusId) || res.levels[0];
    setLevels(res.levels);
    if (focusLvl) {
      setOutline(focusLvl.outline);
      setSkeleton(focusLvl.skeleton);
    }
    setPlanes(res.planes);
    setFlashingAssignments(res.flashingAssignments);
    setFlashingConflicts(res.flashingConflicts);
    if (params.wallPlan !== undefined || wallPlan !== null) {
      setWallPlan(res.wallPlan);
    }
    setLayoutResult(null);
    layoutResultRef.current = null;
    layoutStaleRef.current = true;
    setRecomputeSeq((s) => s + 1);
    return res;
  };

  const applyLevelsUpdate = (
    nextLevels: RoofLevel[],
    prevPlanes: RoofPlane[] = planes,
    defaultPitchDeg = configuredDefaultPitchDeg,
    focusId: string = activeLevelId
  ): RoofPlane[] => {
    const ensured = ensureFaces(
      createRoofPipelineState({
        levels: nextLevels,
        planes: prevPlanes,
        dirty: { faces: true }
      }),
      { defaultPitchDeg, preserveUserDeleted: true }
    );
    setIsFacesDirty(false);
    const recomputed = commitRecomputedGeometry({
      levels: ensured.state.levels,
      planes: ensured.state.planes,
      focusLevelId: focusId,
      isFacesDirty: false
    });
    return recomputed.planes;
  };

  const handleApplyAiRoof = (
    points: { x: number; y: number }[],
    pitchDeg: number,
    gableEdgeIndices?: number[]
  ) => {
    pushUndoSnapshot();
    setSelectedPreset('custom');
    const verified = normalizeAndVerifyAiRoofOutline(points, pitchDeg);
    let newOutline = { ...verified.outline, id: `roof-ai-${Date.now()}` };
    let newSkel = verified.skeleton;

    if (gableEdgeIndices && gableEdgeIndices.length > 0) {
      gableEdgeIndices.forEach((edgeIdx) => {
        const edge = newOutline.edges[edgeIdx];
        if (edge) {
          const res = toggleEdgeGable(newOutline, newSkel, edge.id, 'gable');
          if (res.toggledTo) {
            newOutline = res.outline;
            newSkel = res.skeleton;
          }
        }
      });
    }

    const singleLevels = normalizeLevelsFromState(newOutline, newSkel, []);
    const ensured = ensureFaces(
      createRoofPipelineState({
        levels: singleLevels,
        planes: [],
        dirty: { faces: true }
      }),
      { defaultPitchDeg: verified.pitchDeg, preserveUserDeleted: true }
    );
    setActiveLevelId('level-1');
    setAssets([]);
    setPitchBreaks([]);
    commitRecomputedGeometry({
      levels: ensured.state.levels,
      planes: ensured.state.planes,
      focusLevelId: 'level-1',
      assets: [],
      pitchBreaks: [],
      flashingAssignments: [],
      previousFlashingConflicts: [],
      isFacesDirty: false
    });
    setSelectedPlaneId(null);
    setSelectedAssetId(null);
    setSelectedPitchBreakId(null);
    setIsFacesDirty(false);
    setPresetPickState(null);
    clearMultiSelections();
    setActiveTab('canvas_plan');
    const repairSuffix =
      verified.repairsApplied.length > 0 ? ` (${verified.repairsApplied.length} CAD snaps)` : '';
    triggerNotice(`✓ AI loaded ${verified.points.length} corners at ${verified.pitchDeg} °${repairSuffix}`);
  };

  // Execute Deterministic & Hybrid AI Patches safely through single authoritative recompute
  const handleApplyDeterministicPatches = (patches: DeterministicRoofPatch[]) => {
    if (isReadOnlyGeometry || !patches || patches.length === 0) return;
    pushUndoSnapshot();
    let appliedCount = 0;

    let accLevels = levels;
    let accPlanes = planes;
    let accAssignments = flashingAssignments;
    let nextStartPlaneId = startPlaneId;
    let nextFacesDirty = isFacesDirty;
    let needsRecompute = false;

    const pitchUpdates = new Map<string, number>();
    const dirUpdates = new Map<string, 'left' | 'right'>();

    patches.forEach((patch) => {
      if (patch.op === 'set_plane_pitch' && patch.targetId && typeof patch.valueNumber === 'number') {
        pitchUpdates.set(patch.targetId, patch.valueNumber);
        appliedCount++;
      } else if (
        patch.op === 'batch_plane_pitch' &&
        Array.isArray(patch.targetIds) &&
        patch.targetIds.length > 0 &&
        typeof patch.valueNumber === 'number'
      ) {
        patch.targetIds.forEach((tid) => pitchUpdates.set(tid, patch.valueNumber!));
        appliedCount++;
      } else if (
        patch.op === 'set_plane_direction' &&
        patch.targetId &&
        (patch.valueString === 'left' || patch.valueString === 'right')
      ) {
        dirUpdates.set(patch.targetId, patch.valueString);
        appliedCount++;
      } else if (patch.op === 'set_start_plane' && patch.targetId) {
        nextStartPlaneId = patch.targetId;
        setStartPlaneId(patch.targetId);
        setSiteOverride((prev) => ({
          ...(prev || {}),
          startFaceId: patch.targetId!,
          reason: prev?.reason || 'Start face chosen manually for site conditions.'
        }));
        appliedCount++;
      } else if (
        patch.op === 'set_edge_mode' &&
        patch.targetId &&
        (patch.valueString === 'hipped' || patch.valueString === 'gable' || patch.valueString === 'wall')
      ) {
        const edgeId = patch.targetId;
        const mode = patch.valueString;
        const owningLvl =
          accLevels.find((l) => getAllOutlineEdges(l.outline).some((e) => e.id === edgeId)) ||
          focusedLevel;
        const res = setEdgeMode(owningLvl.outline, owningLvl.skeleton, edgeId, mode, {
          edgesOnly: true
        });
        if (res.toggledTo) {
          accLevels = accLevels.map((l) =>
            l.id === owningLvl.id ? { ...l, outline: res.outline } : l
          );
          if (mode === 'hipped') {
            accLevels = unsuppressOutlineEdges(accLevels, [edgeId]);
          }
          if (mode !== 'hipped' && selectedPlaneId) {
            const selPlane = accPlanes.find((p) => p.id === selectedPlaneId);
            if (selPlane?.eaveEdgeId === edgeId) setSelectedPlaneId(null);
          }
          nextFacesDirty = true;
          needsRecompute = true;
          appliedCount++;
        }
      } else if (
        patch.op === 'batch_classify_edges' &&
        Array.isArray(patch.targetIds) &&
        patch.targetIds.length > 0 &&
        patch.valueString
      ) {
        const edgeTypeVal = patch.valueString as EdgeType;
        const targetSet = new Set(patch.targetIds);
        accLevels = accLevels.map((lvl) => {
          const matched = getAllOutlineEdges(lvl.outline)
            .filter((e) => targetSet.has(e.id))
            .map((e) => e.id);
          return matched.length > 0
            ? { ...lvl, outline: applyEdgeType(lvl.outline, matched, edgeTypeVal) }
            : lvl;
        });
        if (edgeTypeVal === 'outline') {
          accLevels = unsuppressOutlineEdges(accLevels, patch.targetIds);
        }
        const ensured = ensureFaces(
          createRoofPipelineState({
            levels: accLevels,
            planes: accPlanes,
            dirty: { faces: true }
          }),
          { defaultPitchDeg: configuredDefaultPitchDeg, preserveUserDeleted: true }
        );
        accLevels = ensured.state.levels;
        accPlanes = ensured.state.planes;
        nextFacesDirty = false;
        needsRecompute = true;
        appliedCount++;
      } else if (patch.op === 'set_edge_wall' && patch.targetId) {
        const edgeId = patch.targetId;
        const owningLvl =
          accLevels.find((l) => getAllOutlineEdges(l.outline).some((e) => e.id === edgeId)) ||
          focusedLevel;
        const nextOutline = setEdgeWall(owningLvl.outline, edgeId, {
          hasWall: patch.valueBoolean ?? true,
          eaveSetbackM: patch.valueNumber
        });
        accLevels = accLevels.map((lvl) =>
          lvl.id === owningLvl.id ? { ...lvl, outline: nextOutline } : lvl
        );
        needsRecompute = true;
        appliedCount++;
      } else if (patch.op === 'auto_assign_flashings') {
        const currentLines = getAssignableRoofLinesMultiLevel(
          accLevels,
          accPlanes,
          assets,
          pitchBreaks
        );
        const added = buildAutoFlashingAssignments({
          assignableLines: currentLines,
          existingAssignments: accAssignments,
          libraryProfiles,
          material: project?.material,
          colorName: project?.colorName
        });
        if (added.length > 0) {
          accAssignments = [...accAssignments, ...added];
          needsRecompute = true;
          appliedCount++;
        }
      }
    });

    if (pitchUpdates.size > 0 || dirUpdates.size > 0) {
      let nextPlanes = [...accPlanes];
      let nextLevels = accLevels;
      accPlanes.forEach((plane) => {
        const nextPitch = pitchUpdates.get(plane.id) ?? plane.pitchDeg;
        const nextDir = dirUpdates.get(plane.id) ?? plane.underlapSide;
        if (nextPitch === plane.pitchDeg && nextDir === plane.underlapSide) return;
        const owningLvl =
          nextLevels.find((l) => l.id === (plane.levelId || 'level-1')) ||
          nextLevels.find((l) => getAllOutlineEdges(l.outline).some((e) => e.id === plane.eaveEdgeId)) ||
          focusedLevel;
        const edge = getAllOutlineEdges(owningLvl.outline).find((e) => e.id === plane.eaveEdgeId);
        if (!edge) {
          nextPlanes = nextPlanes.map((p) =>
            p.id === plane.id ? { ...p, pitchDeg: nextPitch, underlapSide: nextDir } : p
          );
          return;
        }
        const upserted = upsertSinglePlaneViaPipeline({
          levels: nextLevels,
          planes: nextPlanes,
          owningLevelId: owningLvl.id,
          eaveEdge: edge,
          pitchDeg: nextPitch,
          underlapSide: nextDir,
          eaveHeightM: plane.eaveHeightM,
          sheetRunEdgeId: plane.sheetRunEdgeId,
          orderedSheetLengthM: plane.orderedSheetLengthM,
          name: plane.name,
          existingId: plane.id,
          matchBy: 'planeId'
        });
        nextLevels = upserted.state.levels;
        nextPlanes = upserted.state.planes;
      });
      accLevels = nextLevels;
      accPlanes = nextPlanes;
      needsRecompute = true;
    }

    if (needsRecompute) {
      setIsFacesDirty(nextFacesDirty);
      const recomputed = commitRecomputedGeometry({
        levels: accLevels,
        planes: accPlanes,
        flashingAssignments: accAssignments,
        isFacesDirty: nextFacesDirty,
        skipLayout: true
      });
      if (nextStartPlaneId !== startPlaneId) {
        setStartPlaneId(nextStartPlaneId);
      }
      if (appliedCount > 0) {
        const firstConflict =
          recomputed.eaveHeightConflicts[0]?.message ||
          recomputed.flashingConflicts[0]?.message ||
          recomputed.pitchConflicts[0]?.message;
        triggerNotice(
          firstConflict
            ? `✓ Applied ${appliedCount} fix${appliedCount > 1 ? 'es' : ''} · ⚠ ${firstConflict}`
            : `✓ Applied ${appliedCount} AI-verified deterministic fix${appliedCount > 1 ? 'es' : ''}`
        );
      }
      return;
    }

    if (appliedCount > 0) {
      triggerNotice(`✓ Applied ${appliedCount} AI-verified deterministic fix${appliedCount > 1 ? 'es' : ''}`);
    }
  };

  const handleExecuteAiAction = (action: {
    type: 'select_plane' | 'open_flashings' | 'open_bom' | 'open_bom_quote' | 'open_audit' | 'none';
    targetId?: string;
    label?: string;
  }) => {
    if (action.type === 'select_plane') {
      const target =
        planes.find((p) => p.id === action.targetId || p.code === action.targetId) ||
        planes[0] ||
        null;
      if (target) {
        handleSelectPlane(target.id);
      }
    } else if (action.type === 'open_flashings') {
      setActiveTab('canvas_plan');
      const nextUnassigned = assignableLines.find(
        (l) => !flashingAssignments.some((a) => a.lineId === l.lineId)
      );
      if (nextUnassigned) {
        setActiveFlashingLineId(nextUnassigned.lineId);
      }
    } else if (action.type === 'open_bom') {
      setOrderModalTab('orders');
      setIsOrderModalOpen(true);
    } else if (action.type === 'open_bom_quote') {
      setOrderModalTab('quote');
      setIsOrderModalOpen(true);
    } else if (action.type === 'open_audit') {
      setIsAiCopilotOpen(true);
    }
  };

  const latestLayoutInputsRef = useRef<{
    levels: RoofLevel[];
    planes: RoofPlane[];
    sheetSpec: SheetSpec;
    sheetOrderMode: SheetOrderMode;
    startPlaneId?: string;
    siteOverride?: OffcutSiteOverride;
    offcutProfileKey: string;
    assets: RoofAsset[];
    pitchBreaks: PitchBreakLine[];
    defaultPitchDeg: number;
  } | null>(null);
  latestLayoutInputsRef.current = {
    levels,
    planes,
    sheetSpec,
    sheetOrderMode,
    startPlaneId: startPlaneId || undefined,
    siteOverride,
    offcutProfileKey: offcutProfileKeyForFamily(roofProfileFamily),
    assets,
    pitchBreaks,
    defaultPitchDeg: configuredDefaultPitchDeg
  };

  const clearLayoutTimer = () => {
    if (layoutTimerRef.current !== null) {
      window.clearTimeout(layoutTimerRef.current);
      layoutTimerRef.current = null;
    }
  };

  const runLayoutNow = async (options?: {
    allowFaceRebuild?: boolean;
  }): Promise<RoofLayoutResult | null> => {
    const inputs = latestLayoutInputsRef.current;
    if (!inputs) return null;
    clearLayoutTimer();
    const seq = ++layoutSeqRef.current;
    layoutStaleRef.current = true;
    setLayoutComputing(true);
    setLayoutError(null);
    try {
      const res = await requestRoofLayout({
        ...inputs,
        offcutConfig: roofOffcutConfig,
        preserveUserDeleted: true,
        allowFaceRebuild: Boolean(options?.allowFaceRebuild)
      });
      if (seq !== layoutSeqRef.current) return null;
      layoutStaleRef.current = false;
      setLayoutComputing(false);
      setLayoutError(null);
      setLayoutResult(res.layout);
      layoutResultRef.current = res.layout;
      return res;
    } catch (err) {
      if (seq !== layoutSeqRef.current) return null;
      setLayoutComputing(false);
      setLayoutError(err instanceof Error ? err.message : 'Unable to build sheet plan');
      throw err;
    }
  };

  const ensureFreshLayout = async (): Promise<LayoutResult | null> => {
    const inputs = latestLayoutInputsRef.current;
    if (!inputs || inputs.planes.length === 0) return null;
    if (!layoutStaleRef.current && layoutResultRef.current) {
      return layoutResultRef.current;
    }
    const res = await runLayoutNow();
    return res?.layout ?? layoutResultRef.current;
  };

  // Recompute layout off the main thread whenever roof areas, specs, assets, pitch breaks, start edge, or ordering mode change.
  useEffect(() => {
    clearLayoutTimer();
    layoutSeqRef.current += 1;
    layoutStaleRef.current = true;
    if (planes.length === 0 || isFacesDirty) {
      setLayoutComputing(false);
      setLayoutError(null);
      setLayoutResult(null);
      layoutResultRef.current = null;
      return;
    }
    setLayoutComputing(true);
    layoutTimerRef.current = window.setTimeout(() => {
      layoutTimerRef.current = null;
      void runLayoutNow().catch(() => undefined);
    }, 150);
    return () => {
      clearLayoutTimer();
      layoutSeqRef.current += 1;
    };
  }, [
    levels,
    planes,
    isFacesDirty,
    sheetSpec,
    startPlaneId,
    siteOverride,
    roofProfileFamily,
    assets,
    pitchBreaks,
    sheetOrderMode
  ]);

  const handleSetStartPlane = (planeId: string) => {
    if (isReadOnlyGeometry) return;
    setStartPlaneId(planeId);
    setSiteOverride((prev) => ({
      ...(prev || {}),
      startFaceId: planeId,
      reason: prev?.reason || 'Start face chosen manually for site conditions.'
    }));
    const target = planes.find((p) => p.id === planeId);
    triggerNotice(`★ Start Edge: ${target?.name || 'Section ' + target?.code}`);
  };

  const triggerNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 2800);
  };

  // Roof lay edits save to this job only: start face with reason, face order and
  // lay direction. The worker rebuilds the plan and the per-job store keeps it.
  const handleApplyRoofLay = (next: OffcutSiteOverride) => {
    setSiteOverride(next);
    const target = planes.find(
      (p) => p.id === next.startFaceId || (next.startFaceCode && p.code === next.startFaceCode)
    );
    if (target && target.id !== startPlaneId) setStartPlaneId(target.id);
    if (project && onUpdateProject) {
      onUpdateProject({
        ...project,
        siteOverride: next,
        roofPlanModel: {
          ...(project.roofPlanModel || {}),
          siteOverride: next
        }
      });
    }
    if (activeQuote && onUpdateQuote) {
      onUpdateQuote({
        ...activeQuote,
        roofPlanModel: {
          ...(activeQuote.roofPlanModel || {}),
          siteOverride: next
        }
      });
    }
    triggerNotice('✓ Roof lay saved for this job');
  };

  // Level Switcher & Multi-Tier Management
  const handleSelectLevel = (nextLevelId: string) => {
    setActiveLevelId(nextLevelId);
    const target = levels.find((l) => l.id === nextLevelId) || levels[0];
    if (target) {
      setOutline(target.outline);
      setSkeleton(target.skeleton);
    }
  };

  const handleAddLevel = () => {
    if (isReadOnlyGeometry) return;
    const existingNums = levels.map((l) => {
      const m = l.id.match(/level-(\d+)/);
      return m ? parseInt(m[1], 10) : 1;
    });
    const nextIdx = (existingNums.length > 0 ? Math.max(...existingNums) : 1) + 1;
    const maxZ = levels.length > 0 ? Math.max(...levels.map((l) => l.eaveHeightM)) : 2.7;
    const nextZ = +(maxZ + 1.5).toFixed(2);
    const yOffset = Math.max(0, (levels.length - 1) * -4.2);
    const newLvl = createRoofLevelWithSkeleton(
      nextIdx,
      `Level ${nextIdx} (${nextZ} m)`,
      nextZ,
      [
        { x: 0, y: yOffset - 4.5 },
        { x: 10, y: yOffset - 4.5 },
        { x: 10, y: yOffset },
        { x: 0, y: yOffset }
      ],
      ['outline', 'verge', 'outline', 'verge']
    );
    const nextLevels = [...levels, newLvl];
    setActiveLevelId(newLvl.id);
    applyLevelsUpdate(nextLevels, planes, configuredDefaultPitchDeg, newLvl.id);
    triggerNotice(`✓ Added ${newLvl.code} @ Z:${nextZ} m`);
  };

  const handleUpdateLevelHeight = (levelId: string, heightM: number) => {
    if (isReadOnlyGeometry) return;
    pushUndoSnapshot();
    const clampedZ = +Math.max(0.5, Math.min(30, heightM)).toFixed(2);
    const nextLevels = levels.map((lvl) => {
      if (lvl.id !== levelId) return lvl;
      return {
        ...lvl,
        eaveHeightM: clampedZ,
        outline: {
          ...lvl.outline,
          edges: lvl.outline.edges.map((e) =>
            e.type === 'outline' ? { ...e, eaveHeightM: clampedZ, eaveHeightPinned: false } : e
          )
        }
      };
    });
    const basePlanes = planes.map((p) =>
      (p.levelId || 'level-1') === levelId ? { ...p, eaveHeightM: clampedZ } : p
    );
    commitRecomputedGeometry({ levels: nextLevels, planes: basePlanes, isFacesDirty });
    triggerNotice(`✓ Level Z set to ${clampedZ} m`);
  };

  const owningLevelIsFocused = (levelId: string) =>
    focusedLevel.id === levelId;

  const handleDeleteLevel = (levelId: string) => {
    if (isReadOnlyGeometry) return;
    if (levels.length <= 1) {
      triggerNotice('At least 1 roof level is required');
      return;
    }
    const nextLevels = levels.filter((l) => l.id !== levelId);
    const nextActiveId =
      activeLevelId === levelId ? (nextLevels.length > 1 ? 'all' : nextLevels[0].id) : activeLevelId;
    setActiveLevelId(nextActiveId);
    const synced = applyLevelsUpdate(
      nextLevels,
      planes.filter((p) => (p.levelId || 'level-1') !== levelId),
      configuredDefaultPitchDeg,
      nextActiveId
    );
    if (selectedPlaneId && !synced.some((p) => p.id === selectedPlaneId)) {
      setSelectedPlaneId(null);
    }
    triggerNotice('Removed roof level');
  };

  // Synchronized Outline Update (supports additive same-level / separate-level bodies & never auto-generates skeletons unless explicitly requested)
  const handleUpdateOutline = (
    newOutline: RoofOutline,
    options?: {
      autoGenerateSkeleton?: boolean;
      mode?: 'replace' | 'add';
      attachedEdgeId?: string;
      separateLevel?: boolean;
      scaleFactor?: number;
      scaleAnchor?: Point2D;
    }
  ) => {
    const hasExistingFootprint = levels.some((l) => l.outline.points.length >= 3);
    if (options?.mode === 'add' && hasExistingFootprint && newOutline.points.length >= 3) {
      const existingNums = levels.map((l) => {
        const m = l.id.match(/level-(\d+)/);
        return m ? parseInt(m[1], 10) : 1;
      });
      const nextIdx = (existingNums.length > 0 ? Math.max(...existingNums) : 1) + 1;
      const parentLvl = options.attachedEdgeId ? findLevelForEdge(options.attachedEdgeId) : focusedLevel;
      const isSameLevelBody = Boolean(options.attachedEdgeId) || !options.separateLevel;
      const rootLevelId = parentLvl.parentLevelId || parentLvl.id;
      const baseZ = parentLvl.eaveHeightM;
      const levelId = `level-${nextIdx}`;
      const prefix = `l${nextIdx}__`;
      const normalizedNewOutline: RoofOutline = {
        ...newOutline,
        id: newOutline.id || `outline-${levelId}`,
        levelId,
        edges: newOutline.edges.map((e, idx) => ({
          ...e,
          id: e.id.startsWith(prefix)
            ? e.id
            : `${prefix}${e.id.replace(/^l\d+__/, '') || `edge-out-${idx + 1}`}`,
          levelId,
          eaveHeightM: e.eaveHeightM
        }))
      };
      const newLvlBase: RoofLevel = {
        id: levelId,
        code: isSameLevelBody ? parentLvl.code : `L${nextIdx}`,
        name: options.attachedEdgeId
          ? `${parentLvl.name} Wing`
          : isSameLevelBody
          ? `${parentLvl.name} Ring`
          : `Roof ${nextIdx} (${baseZ} m)`,
        eaveHeightM: baseZ,
        ...(isSameLevelBody ? { parentLevelId: rootLevelId } : {}),
        outline: normalizedNewOutline,
        skeleton: []
      };
      const newLvl = options?.autoGenerateSkeleton
        ? ensureSkeleton(createRoofPipelineState({ levels: [newLvlBase], planes: [] }), {
            mode: 'auto'
          }).state.levels[0]
        : newLvlBase;
      const nextLevels = [...levels, newLvl];
      const nextActiveId = isSameLevelBody ? parentLvl.id : newLvl.id;
      setActiveLevelId(nextActiveId);
      commitRecomputedGeometry({
        levels: nextLevels,
        planes,
        focusLevelId: nextActiveId,
        isFacesDirty: true,
        skipLayout: true
      });
      setIsFacesDirty(true);
      setPresetPickState(null);
      const focusEdge =
        newLvl.outline.edges.find((e) => e.type !== 'wall' && e.type !== 'apron') ||
        newLvl.outline.edges[0];
      if (focusEdge) {
        setSelectedEdgeIds([focusEdge.id]);
      }
      triggerNotice(
        options.attachedEdgeId
          ? `✓ Attached roof wing to ${parentLvl.code} (classify edges or run Hip/Gable/Mono)`
          : isSameLevelBody
          ? `✓ Added roof outline to ${parentLvl.code} (classify edges or run Hip/Gable/Mono)`
          : `✓ Added separate roof ${newLvl.code} (existing roofs preserved)`
      );
      return;
    }

    const targetLvl =
      options?.mode === 'replace'
        ? focusedLevel
        : newOutline.edges.length > 0
        ? levels.find((l) => getAllOutlineEdges(l.outline).some((e) => e.id === newOutline.edges[0].id)) || focusedLevel
        : focusedLevel;

    const isFreshUnclassifiedOutline =
      normalizedCheckUnclassified(newOutline) && targetLvl.outline.points.length === 0;

    const normalizedOutline: RoofOutline = {
      ...newOutline,
      levelId: targetLvl.id,
      edges: newOutline.edges.map((e) => ({
        ...e,
        levelId: e.levelId ?? targetLvl.id,
        eaveHeightM: isFreshUnclassifiedOutline ? e.eaveHeightM : e.eaveHeightM ?? targetLvl.eaveHeightM
      }))
    };

    const nextSkel =
      normalizedOutline.edges.length === 0
        ? []
        : options?.autoGenerateSkeleton && normalizedOutline.points.length >= 3
        ? ensureSkeleton(
            createRoofPipelineState({
              levels: [{ ...targetLvl, outline: normalizedOutline, skeleton: [] }],
              planes: []
            }),
            { mode: 'auto' }
          ).state.levels[0].skeleton
        : options?.scaleFactor && options?.scaleAnchor
        ? scaleSkeletonUniformly(targetLvl.skeleton, options.scaleFactor, options.scaleAnchor).map(
            (s) => ({ ...s, levelId: s.levelId ?? targetLvl.id })
          )
        : remapSkeletonForOutlineResize(targetLvl.outline, normalizedOutline, targetLvl.skeleton);

    const nextLevels = levels.map((l) =>
      l.id === targetLvl.id
        ? {
            ...l,
            outline: normalizedOutline,
            skeleton: nextSkel
          }
        : l
    );
    if (normalizedOutline.edges.length > 0) {
      if (isFreshUnclassifiedOutline) {
        commitRecomputedGeometry({
          levels: nextLevels,
          planes,
          focusLevelId: targetLvl.id,
          isFacesDirty: true,
          skipLayout: true
        });
        setIsFacesDirty(true);
        const focusEdge = normalizedOutline.edges[0];
        if (focusEdge) setSelectedEdgeIds([focusEdge.id]);
      } else {
        const ensured = ensureFaces(
          createRoofPipelineState({ levels: nextLevels, planes, dirty: { faces: true } }),
          { preserveUserDeleted: true }
        );
        commitRecomputedGeometry({
          levels: ensured.state.levels,
          planes: ensured.state.planes,
          focusLevelId: targetLvl.id,
          isFacesDirty
        });
      }
    } else if (nextLevels.length === 1) {
      setAssets([]);
      setPitchBreaks([]);
      commitRecomputedGeometry({
        levels: nextLevels,
        planes: [],
        focusLevelId: targetLvl.id,
        assets: [],
        pitchBreaks: [],
        flashingAssignments: [],
        previousFlashingConflicts: [],
        isFacesDirty: false
      });
      setIsFacesDirty(false);
    } else {
      commitRecomputedGeometry({
        levels: nextLevels,
        planes,
        focusLevelId: targetLvl.id,
        isFacesDirty
      });
    }
  };

  function normalizedCheckUnclassified(ol: RoofOutline): boolean {
    return ol.edges.length >= 3 && ol.edges.every((e) => e.type === 'unclassified');
  }

  // Synchronized Roof Lines Update (partitions across levels when viewing All Levels)
  const handleUpdateSkeleton = (newSkel: SkeletonLine[]) => {
    if (activeLevelId === 'all' && levels.length > 1) {
      const grouped = new Map<string, SkeletonLine[]>();
      levels.forEach((l) => grouped.set(l.id, []));
      const validIds = new Set(levels.map((l) => l.id));

      newSkel.forEach((s) => {
        let ownerId = s.levelId && validIds.has(s.levelId) ? s.levelId : undefined;
        if (!ownerId) {
          const mid = { x: (s.from.x + s.to.x) / 2, y: (s.from.y + s.to.y) / 2 };
          ownerId = levels.find((l) => isPointInPolygon(mid, l.outline.points))?.id;
        }
        const resolvedId = ownerId || levels[0].id;
        grouped.get(resolvedId)?.push({ ...s, levelId: resolvedId });
      });

      const rawNextLevels = levels.map((l) => ({
        ...l,
        skeleton: grouped.get(l.id) || []
      }));
      const manPipe = ensureSkeleton(
        createRoofPipelineState({ levels: rawNextLevels, planes }),
        { mode: 'manual' }
      ).state;
      const ensured = manPipe.levels.some((l) => l.outline.edges.length > 0)
        ? ensureFaces(
            createRoofPipelineState({ levels: manPipe.levels, planes, dirty: { faces: true } }),
            { preserveUserDeleted: true }
          )
        : null;
      commitRecomputedGeometry({
        levels: ensured ? ensured.state.levels : manPipe.levels,
        planes: ensured ? ensured.state.planes : planes,
        isFacesDirty
      });
      return;
    }

    const targetLvl = focusedLevel;
    const normalizedSkel = newSkel.map((s) => ({ ...s, levelId: s.levelId ?? targetLvl.id }));
    const rawNextLevels = levels.map((l) =>
      l.id === targetLvl.id ? { ...l, skeleton: normalizedSkel } : l
    );
    const manPipe = ensureSkeleton(
      createRoofPipelineState({ levels: rawNextLevels, planes }),
      { mode: 'manual', targetLevelIds: [targetLvl.id] }
    ).state;
    const ensured =
      targetLvl.outline.edges.length > 0
        ? ensureFaces(
            createRoofPipelineState({ levels: manPipe.levels, planes, dirty: { faces: true } }),
            { preserveUserDeleted: true }
          )
        : null;
    commitRecomputedGeometry({
      levels: ensured ? ensured.state.levels : manPipe.levels,
      planes: ensured ? ensured.state.planes : planes,
      focusLevelId: targetLvl.id,
      isFacesDirty
    });
  };

  // Toggle Ridge/Hip Junction between Hipped End and Gable End
  const handleToggleJunctionGable = (junctionId: string) => {
    if (isReadOnlyGeometry) return;
    const targetLvl = focusedLevel;
    const res = toggleJunctionGable(targetLvl.outline, targetLvl.skeleton, junctionId);
    if (!res.toggledTo) return;
    const nextLevels = levels.map((l) =>
      l.id === targetLvl.id ? { ...l, outline: res.outline, skeleton: res.skeleton } : l
    );
    const updatedPlanes = applyLevelsUpdate(nextLevels, planes);
    if (selectedPlaneId && !updatedPlanes.some((p) => p.id === selectedPlaneId)) {
      setSelectedPlaneId(null);
    }
    if (res.toggledTo === 'gable') {
      triggerNotice('✓ Toggled junction to Gable End');
    } else {
      triggerNotice('✓ Restored junction to Hipped End');
    }
  };

  // Edge classification switcher (Hipped Eave | Gable | Wall | Apron | Ridge)
  // Mutates edges only — never runs wavefront or auto-rebuilds faces until Build Faces / Run takeoff
  const handleSetEdgeMode = (
    edgeId: string,
    mode: 'hipped' | 'gable' | 'wall' | 'apron' | 'ridge'
  ) => {
    if (isReadOnlyGeometry) return;
    pushUndoSnapshot();
    const owningLvl = findLevelForEdge(edgeId);
    const res = setEdgeMode(owningLvl.outline, owningLvl.skeleton, edgeId, mode, {
      edgesOnly: true
    });
    if (!res.toggledTo) return;
    let nextLevels = levels.map((l) =>
      l.id === owningLvl.id ? { ...l, outline: res.outline } : l
    );
    if (mode === 'hipped') {
      nextLevels = unsuppressOutlineEdges(nextLevels, [edgeId]);
    }
    if (mode !== 'hipped' && selectedPlaneId) {
      const selPlane = planes.find((p) => p.id === selectedPlaneId);
      if (selPlane?.eaveEdgeId === edgeId) setSelectedPlaneId(null);
    }
    setIsFacesDirty(true);
    commitRecomputedGeometry({
      levels: nextLevels,
      planes,
      isFacesDirty: true,
      skipLayout: true
    });
    const labelMap: Record<typeof mode, string> = {
      hipped: 'Eave (Hipped)',
      gable: 'Gable End',
      wall: 'Wall Abutment',
      apron: 'Apron Flashing',
      ridge: 'High Ridge'
    };
    triggerNotice(`✓ Edge set to ${labelMap[mode]} · Click Build Faces to refresh 3D & cuts`);
  };

  // Toggle ANY perimeter edge / facet between Hipped Slope ('outline') and Gable End ('verge')
  const handleToggleEdgeGable = (edgeId: string, forceMode?: 'hipped' | 'gable') => {
    const owningLvl = findLevelForEdge(edgeId);
    const edge = getAllOutlineEdges(owningLvl.outline).find((e) => e.id === edgeId);
    const targetMode: 'hipped' | 'gable' =
      forceMode ?? (edge?.type === 'verge' || edge?.type === 'rake' ? 'hipped' : 'gable');
    handleSetEdgeMode(edgeId, targetMode);
  };

  // Direct Edge Eave Length Resize (establishes exact wall/eave length for related facets)
  const handleUpdateEdgeLength = (edgeId: string, lengthM: number) => {
    if (isReadOnlyGeometry) return;
    pushUndoSnapshot();
    const clampedLen = +Math.max(0.5, Math.min(100, lengthM)).toFixed(2);
    const owningLvl = findLevelForEdge(edgeId);
    const resizedOutline = updateEdgeLength(owningLvl.outline, edgeId, clampedLen);
    const nextSkel = remapSkeletonForOutlineResize(
      owningLvl.outline,
      resizedOutline,
      owningLvl.skeleton
    );
    const nextLevels = levels.map((l) =>
      l.id === owningLvl.id ? { ...l, outline: resizedOutline, skeleton: nextSkel } : l
    );
    applyLevelsUpdate(nextLevels, planes);
    triggerNotice(`✓ Wall / eave length set to ${clampedLen} m`);
  };

  // Direct Edge / Plane Eave Height Z Pin or Clear (`heightM: null` restores pitch-driven rule)
  const handleUpdateEdgeEaveHeight = (edgeId: string, heightM: number | null) => {
    if (isReadOnlyGeometry) return;
    pushUndoSnapshot();
    const clampedZ =
      heightM === null ? null : +Math.max(0.5, Math.min(30, heightM)).toFixed(2);
    const owningLvl = findLevelForEdge(edgeId);
    const nextLevels = levels.map((lvl) => {
      if (lvl.id !== owningLvl.id) return lvl;
      return {
        ...lvl,
        outline: applyEaveHeightToEdges(lvl.outline, [edgeId], clampedZ)
      };
    });
    const preSolved =
      clampedZ === null
        ? planes
        : planes.map((p) => (p.eaveEdgeId === edgeId ? { ...p, eaveHeightM: clampedZ } : p));
    const recomputed = commitRecomputedGeometry({
      levels: nextLevels,
      planes: preSolved,
      resetUnpinnedToLevelDefault: clampedZ === null,
      isFacesDirty
    });
    if (clampedZ === null) {
      triggerNotice('✓ Eave height pin cleared — facets, flashings & 3D updated');
    } else if (recomputed.eaveHeightConflicts.length > 0) {
      triggerNotice(
        `⚠ Eave Z pinned to ${clampedZ} m · ${recomputed.eaveHeightConflicts[0].message}`
      );
    } else {
      triggerNotice(`✓ Eave Z pinned to ${clampedZ} m`);
    }
  };

  const handleUpdatePlaneEaveHeight = (planeId: string, heightM: number | null) => {
    if (isReadOnlyGeometry) return;
    const targetPlane = planes.find((p) => p.id === planeId);
    if (!targetPlane) return;
    handleUpdateEdgeEaveHeight(targetPlane.eaveEdgeId, heightM);
  };

  const handleApplyEaveHeightToFace = (targetEdgeOrPlaneId: string, heightM: number) => {
    if (isReadOnlyGeometry) return;
    pushUndoSnapshot();
    const clampedZ = +Math.max(0.5, Math.min(30, heightM)).toFixed(2);
    const owningPlane = planes.find(
      (p) => p.id === targetEdgeOrPlaneId || p.eaveEdgeId === targetEdgeOrPlaneId
    );
    const owningLvl = owningPlane
      ? levels.find((l) => l.id === (owningPlane.levelId || 'level-1')) ||
        findLevelForEdge(owningPlane.eaveEdgeId || targetEdgeOrPlaneId)
      : findLevelForEdge(targetEdgeOrPlaneId);
    const updatedOutline = applyEaveHeightToFaceEaves(
      owningLvl.outline,
      planes,
      targetEdgeOrPlaneId,
      clampedZ
    );
    const updatedEdgeIds = new Set(
      updatedOutline.edges
        .filter((e, i) => e.type === 'outline' && e.eaveHeightM !== owningLvl.outline.edges[i]?.eaveHeightM)
        .map((e) => e.id)
    );
    if (owningPlane?.eaveEdgeId) updatedEdgeIds.add(owningPlane.eaveEdgeId);
    const direct = updatedOutline.edges.find((e) => e.id === targetEdgeOrPlaneId && e.type === 'outline');
    if (direct) updatedEdgeIds.add(direct.id);

    const nextLevels = levels.map((lvl) =>
      lvl.id === owningLvl.id ? { ...lvl, outline: updatedOutline } : lvl
    );
    const basePlanes = planes.map((p) =>
      updatedEdgeIds.has(p.eaveEdgeId) || (owningPlane && p.id === owningPlane.id)
        ? { ...p, eaveHeightM: clampedZ }
        : p
    );
    const recomputed = commitRecomputedGeometry({
      levels: nextLevels,
      planes: basePlanes,
      isFacesDirty
    });
    triggerNotice(
      recomputed.eaveHeightConflicts.length > 0
        ? `⚠ Pinned Z=${clampedZ} m on face eaves · ${recomputed.eaveHeightConflicts[0].message}`
        : `✓ Pinned Z=${clampedZ} m to eaves on this face`
    );
  };

  const handleApplyEaveHeightToLevel = (levelIdOrEdgeId: string, heightM: number) => {
    if (isReadOnlyGeometry) return;
    pushUndoSnapshot();
    const clampedZ = +Math.max(0.5, Math.min(30, heightM)).toFixed(2);
    const targetLvl =
      levels.find((l) => l.id === levelIdOrEdgeId) || findLevelForEdge(levelIdOrEdgeId);
    const updatedOutline = applyEaveHeightToLevelEaves(targetLvl.outline, clampedZ);
    const updatedOutlineEdgeIds = new Set(
      updatedOutline.edges.filter((e) => e.type === 'outline').map((e) => e.id)
    );
    const nextLevels = levels.map((lvl) =>
      lvl.id === targetLvl.id ? { ...lvl, eaveHeightM: clampedZ, outline: updatedOutline } : lvl
    );
    const basePlanes = planes.map((p) =>
      (p.levelId || 'level-1') === targetLvl.id && updatedOutlineEdgeIds.has(p.eaveEdgeId)
        ? { ...p, eaveHeightM: clampedZ }
        : p
    );
    commitRecomputedGeometry({
      levels: nextLevels,
      planes: basePlanes,
      resetUnpinnedToLevelDefault: true,
      isFacesDirty
    });
    triggerNotice(`✓ Applied base Z=${clampedZ} m to all eaves on ${targetLvl.code}`);
  };

  // Non-destructive Wall & Eave Width (Setback) Update — routes through single recompute for wallPlan & 3D sync
  const handleUpdateEdgeWall = (
    edgeId: string,
    updates: { hasWall?: boolean; eaveSetbackM?: number }
  ) => {
    if (isReadOnlyGeometry) return;
    pushUndoSnapshot();
    const owningLvl = findLevelForEdge(edgeId);
    const nextOutline = setEdgeWall(owningLvl.outline, edgeId, updates);
    const nextLevels = levels.map((lvl) =>
      lvl.id === owningLvl.id ? { ...lvl, outline: nextOutline } : lvl
    );
    commitRecomputedGeometry({
      levels: nextLevels,
      planes,
      isFacesDirty,
      skipLayout: true
    });
    if (updates.eaveSetbackM !== undefined) {
      triggerNotice(`✓ Eave setback set to ${updates.eaveSetbackM.toFixed(2)} m`);
    } else if (updates.hasWall !== undefined) {
      triggerNotice(updates.hasWall ? '✓ Wall enabled below roof' : '✓ Wall removed on edge');
    }
  };

  // Apply Typology Preset (Hip / Gable / Mono — edges only; never builds faces or runs wavefront)
  const handleApplyRoofStylePreset = (
    mode: 'hipped' | 'gable' | 'mono',
    options?: { bargeEdgeIds?: string[]; lowEaveEdgeId?: string }
  ) => {
    if (isReadOnlyGeometry) return;
    const targetLvl = focusedLevel;
    const res = applyTypologyPresetEdges(targetLvl.outline, mode, options);
    if (res.needsPick === 'two_barges') {
      setPresetPickState({ mode: 'gable_barges', pickedEdgeIds: [], levelId: targetLvl.id });
      triggerNotice('Tap 2 edges: these are the barges');
      return;
    }
    if (res.needsPick === 'low_eave') {
      setPresetPickState({ mode: 'mono_low_eave', levelId: targetLvl.id });
      triggerNotice('Tap 1 low eave edge for Mono slope');
      return;
    }
    if (!res.applied) return;
    pushUndoSnapshot();
    const nextLevels = levels.map((l) =>
      l.id === targetLvl.id ? { ...l, outline: res.outline } : l
    );
    setPresetPickState(null);
    setSelectedPlaneId(null);
    setIsFacesDirty(true);
    commitRecomputedGeometry({
      levels: nextLevels,
      planes,
      isFacesDirty: true,
      skipLayout: true
    });
    triggerNotice(
      mode === 'hipped'
        ? '✓ Edges set for Hip — click Build Faces or Auto Lines'
        : mode === 'gable'
        ? '✓ Edges set for Gable — click Build Faces or Auto Lines'
        : '✓ Edges set for Mono — click Build Faces'
    );
  };

  const handlePickEdgeForPreset = (edgeId: string) => {
    if (!presetPickState) return;
    if (presetPickState.mode === 'mono_low_eave') {
      handleApplyRoofStylePreset('mono', { lowEaveEdgeId: edgeId });
      return;
    }
    const already = presetPickState.pickedEdgeIds.includes(edgeId);
    const nextPicked = already
      ? presetPickState.pickedEdgeIds.filter((id) => id !== edgeId)
      : [...presetPickState.pickedEdgeIds, edgeId];
    if (nextPicked.length >= 2) {
      handleApplyRoofStylePreset('gable', { bargeEdgeIds: nextPicked.slice(0, 2) });
    } else {
      setPresetPickState({ ...presetPickState, pickedEdgeIds: nextPicked });
      triggerNotice('Tap 1 more edge for the second barge');
    }
  };

  // Live Pitch Adjustment
  const handleUpdatePlanePitch = (planeId: string, pitchDeg: number) => {
    if (isReadOnlyGeometry) return;
    const plane = planes.find((p) => p.id === planeId);
    if (!plane) return;
    const owningLvl =
      levels.find((l) => l.id === (plane.levelId || 'level-1')) ||
      levels.find((l) => getAllOutlineEdges(l.outline).some((e) => e.id === plane.eaveEdgeId)) ||
      focusedLevel;
    const edge = getAllOutlineEdges(owningLvl.outline).find((e) => e.id === plane.eaveEdgeId);
    if (!edge) {
      const nextPlanes = planes.map((p) => (p.id === planeId ? { ...p, pitchDeg } : p));
      commitRecomputedGeometry({ levels, planes: nextPlanes, isFacesDirty });
      return;
    }
    const upserted = upsertSinglePlaneViaPipeline({
      levels,
      planes,
      owningLevelId: owningLvl.id,
      eaveEdge: edge,
      pitchDeg,
      underlapSide: plane.underlapSide,
      eaveHeightM: plane.eaveHeightM,
      sheetRunEdgeId: plane.sheetRunEdgeId,
      orderedSheetLengthM: plane.orderedSheetLengthM,
      name: plane.name,
      existingId: plane.id,
      matchBy: 'planeId'
    });
    commitRecomputedGeometry({
      levels: upserted.state.levels,
      planes: upserted.state.planes,
      isFacesDirty
    });
  };

  // Live Lay Direction Adjustment
  const handleUpdatePlaneDirection = (planeId: string, underlapSide: 'left' | 'right') => {
    if (isReadOnlyGeometry) return;
    const plane = planes.find((p) => p.id === planeId);
    if (!plane) return;
    const owningLvl =
      levels.find((l) => l.id === (plane.levelId || 'level-1')) ||
      levels.find((l) => getAllOutlineEdges(l.outline).some((e) => e.id === plane.eaveEdgeId)) ||
      focusedLevel;
    const edge = getAllOutlineEdges(owningLvl.outline).find((e) => e.id === plane.eaveEdgeId);
    const nextPlanes = !edge
      ? planes.map((p) => (p.id === planeId ? { ...p, underlapSide } : p))
      : upsertSinglePlaneViaPipeline({
          levels,
          planes,
          owningLevelId: owningLvl.id,
          eaveEdge: edge,
          pitchDeg: plane.pitchDeg,
          underlapSide,
          eaveHeightM: plane.eaveHeightM,
          sheetRunEdgeId: plane.sheetRunEdgeId,
          orderedSheetLengthM: plane.orderedSheetLengthM,
          name: plane.name,
          existingId: plane.id,
          matchBy: 'planeId'
        }).state.planes;
    commitRecomputedGeometry({ levels, planes: nextPlanes, isFacesDirty });
  };

  // Site-Measured / Actual Sheet Length to Order Override (Does NOT alter plan geometry)
  const handleUpdatePlaneOrderedSheetLength = (
    planeId: string,
    orderedSheetLengthM: number | undefined
  ) => {
    if (isReadOnlyGeometry) return;
    const cleanLen =
      orderedSheetLengthM !== undefined && Number.isFinite(orderedSheetLengthM) && orderedSheetLengthM > 0.2
        ? +orderedSheetLengthM.toFixed(3)
        : undefined;
    const targetPlane = planes.find((p) => p.id === planeId);
    const nextPlanes = planes.map((plane) =>
      plane.id !== planeId ? plane : { ...plane, orderedSheetLengthM: cleanLen }
    );
    commitRecomputedGeometry({ levels, planes: nextPlanes, isFacesDirty });
    if (cleanLen !== undefined) {
      const mm = Math.round(cleanLen * 1000);
      triggerNotice(
        `✓ ${targetPlane ? `Area ${targetPlane.code}` : 'Face'} sheet order set to ${mm} mm (BOM updated, geometry unchanged)`
      );
    } else if (targetPlane) {
      const modeledMm = Math.round((targetPlane.slopeLength || 0) * 1000);
      triggerNotice(
        `✓ Reset Area ${targetPlane.code} sheet length to modeled run (${modeledMm} mm)`
      );
    }
  };

  const handleSelectPlane = (planeId: string | null) => {
    setSelectedPlaneId(planeId);
    setSelectedAssetId(null);
    setSelectedPitchBreakId(null);
    if (planeId) setSelectedWallFacetId(null);
    if (planeId && !isMobile && lifecycleStage !== 'installing') {
      if (!isInspectorOpen) setIsInspectorOpen(true);

    }
  };

  const handleSelectWallFacet = (facetId: string | null) => {
    setSelectedWallFacetId(facetId);
    if (facetId) {
      setSelectedPlaneId(null);
      setSelectedAssetId(null);
      setSelectedPitchBreakId(null);
    }
    if (facetId && !isMobile) {
      if (!isInspectorOpen) setIsInspectorOpen(true);

    }
  };

  const handleUpdateWallPlan = (nextPlan: WallPlan | null) => {
    if (isReadOnlyGeometry) return;
    setWallPlan(nextPlan);
  };

  const handleUpdateWallFacet = (updatedFacet: WallFacet) => {
    if (isReadOnlyGeometry) return;
    setWallPlan((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        facets: prev.facets.map((f) => (f.id === updatedFacet.id ? updatedFacet : f)),
        builtAt: new Date().toISOString()
      };
    });
  };

  const handleBuildWallFaces = () => {
    if (isReadOnlyGeometry) return;
    const derived = deriveWallPlanFromRoofLevels(
      levels,
      levels[0]?.eaveHeightM || 2.7,
      wallPlan?.facets,
      planes
    );
    if (!derived) {
      triggerNotice('Draw or load a closed roof outline first');
      return;
    }
    setWallPlan(derived);
    if (derived.facets[0]) {
      setSelectedWallFacetId(derived.facets[0].id);
      setSelectedPlaneId(null);
      setSelectedAssetId(null);
      setSelectedPitchBreakId(null);
    }
    setActiveTab('canvas_plan');
    if (!isMobile) {
      setIsInspectorOpen(true);
    }
    const bodyCount = derived.bodies?.length || 1;
    triggerNotice(
      `✓ Built ${bodyCount} ${bodyCount === 1 ? 'body' : 'bodies'} · ${derived.facets.length} faces`
    );
  };

  const handleOpenWallElevation = (facetId: string) => {
    setSelectedWallFacetId(facetId);
    setSelectedPlaneId(null);
    setSelectedAssetId(null);
    setSelectedPitchBreakId(null);
    setWallSubView('elevation');
    setWallViewKey((k) => k + 1);
    setActiveTab('wall_plan');
  };

  const handleOpenWallElevationVerb = () => {
    if (wallPlan && wallPlan.facets.length > 0) {
      handleOpenWallElevation(selectedWallFacetId || wallPlan.facets[0].id);
      return;
    }
    const derived = deriveWallPlanFromRoofLevels(
      levels,
      levels[0]?.eaveHeightM || 2.7,
      undefined,
      planes
    );
    if (!derived || derived.facets.length === 0) {
      triggerNotice('Draw or load a closed roof outline first');
      return;
    }
    setWallPlan(derived);
    handleOpenWallElevation(derived.facets[0].id);
  };

  const applyRoofFromWallPlan = (sourcePlan: WallPlan) => {
    if (isReadOnlyGeometry) return;
    const targetLvl = focusedLevel;
    const idPrefix =
      targetLvl.id !== 'level-1'
        ? `${targetLvl.code.toLowerCase()}__`
        : '';
    const seeded = deriveRoofOutlineFromWallPlan(sourcePlan, {
      levelId: targetLvl.id,
      idPrefix,
      edgeType: 'unclassified'
    });
    if (!seeded) return;

    const nextLevels = levels.map((lvl) =>
      lvl.id === targetLvl.id
        ? {
            ...lvl,
            outline: seeded.outline,
            skeleton: []
          }
        : lvl
    );
    const cleanedPrevPlanes = planes.filter(
      (p) => (p.levelId || 'level-1') !== targetLvl.id
    );
    const ensured = ensureFaces(
      createRoofPipelineState({
        levels: nextLevels,
        planes: cleanedPrevPlanes,
        dirty: { faces: true }
      }),
      { preserveUserDeleted: true }
    );
    const nextPlanes = ensured.state.planes;

    commitRecomputedGeometry({
      levels: nextLevels,
      planes: nextPlanes,
      focusLevelId: targetLvl.id,
      wallPlan: seeded.linkedWallPlan,
      flashingAssignments: [],
      previousFlashingConflicts: [],
      isFacesDirty: true,
      skipLayout: true
    });
    setIsFacesDirty(true);
    setSelectedPlaneId(null);
    setPendingWallPlanForRoof(null);
    setActiveTab('canvas_plan');
    triggerNotice(
      `✓ Seeded ${targetLvl.code} roof outline from wall plan (${seeded.outline.edges.length} edges) — classify eaves to create roof faces`
    );
  };

  const handleBuildRoofFromWallPlan = (sourcePlan?: WallPlan | null) => {
    const targetPlan = sourcePlan || wallPlan;
    if (!targetPlan || targetPlan.points.length < 3) return;
    const hasExistingFootprint = focusedLevel.outline.points.length >= 3;
    if (hasExistingFootprint) {
      setPendingWallPlanForRoof(targetPlan);
      return;
    }
    applyRoofFromWallPlan(targetPlan);
  };

  const handleSelectAsset = (assetId: string | null) => {
    setSelectedAssetId(assetId);
    setSelectedPitchBreakId(null);
    if (assetId) setSelectedWallFacetId(null);
    if (assetId) {
      if (!isInspectorOpen) setIsInspectorOpen(true);

    }
  };

  const handleSelectPitchBreak = (pbId: string | null) => {
    setSelectedPitchBreakId(pbId);
    setSelectedAssetId(null);
    if (pbId) setSelectedWallFacetId(null);
    if (pbId) {
      if (!isInspectorOpen) setIsInspectorOpen(true);

    }
  };

  const handleAddAsset = (asset: RoofAsset) => {
    if (isReadOnlyGeometry) return;
    const nextAssets = [...assets, asset];
    setAssets(nextAssets);
    commitRecomputedGeometry({ levels, planes, assets: nextAssets, isFacesDirty });
    triggerNotice(`✓ Added ${asset.label || asset.type}`);
  };

  const handleUpdateAsset = (asset: RoofAsset) => {
    if (isReadOnlyGeometry) return;
    const nextAssets = assets.map((a) => (a.id === asset.id ? asset : a));
    setAssets(nextAssets);
    commitRecomputedGeometry({ levels, planes, assets: nextAssets, isFacesDirty });
  };

  const handleDeleteAsset = (assetId: string) => {
    if (isReadOnlyGeometry) return;
    const nextAssets = assets.filter((a) => a.id !== assetId);
    setAssets(nextAssets);
    commitRecomputedGeometry({ levels, planes, assets: nextAssets, isFacesDirty });
    if (selectedAssetId === assetId) setSelectedAssetId(null);
    triggerNotice('Feature removed');
  };

  const handleAddPitchBreak = (pb: PitchBreakLine) => {
    if (isReadOnlyGeometry) return;
    const nextBreaks = [...pitchBreaks.filter((x) => x.planeId !== pb.planeId), pb];
    setPitchBreaks(nextBreaks);
    commitRecomputedGeometry({ levels, planes, pitchBreaks: nextBreaks, isFacesDirty });
    triggerNotice(`✓ Pitch break added (${pb.lowerPitchDeg} ° apron)`);
  };

  const handleUpdatePitchBreak = (pb: PitchBreakLine) => {
    if (isReadOnlyGeometry) return;
    const nextBreaks = pitchBreaks.map((x) => (x.id === pb.id ? pb : x));
    setPitchBreaks(nextBreaks);
    commitRecomputedGeometry({ levels, planes, pitchBreaks: nextBreaks, isFacesDirty });
  };

  const handleDeletePitchBreak = (pbId: string) => {
    if (isReadOnlyGeometry) return;
    const nextBreaks = pitchBreaks.filter((p) => p.id !== pbId);
    setPitchBreaks(nextBreaks);
    commitRecomputedGeometry({ levels, planes, pitchBreaks: nextBreaks, isFacesDirty });
    if (selectedPitchBreakId === pbId) setSelectedPitchBreakId(null);
    triggerNotice('Pitch break removed');
  };

  // Change Preset Template (supports both single-level & multi-height terraced/2-storey roofs)
  const handleSelectPreset = (key: RoofOutlinePresetKey) => {
    setSelectedPreset(key);
    setIsTemplateDropdownOpen(false);

    const pipe = buildPresetPipelineState(key, configuredDefaultPitchDeg);
    const isMultiTier = key === 'two_storey_split' || key === 'cascading_terrace';
    const nextActiveId = isMultiTier ? 'all' : 'level-1';

    setActiveLevelId(nextActiveId);
    setAssets([]);
    setPitchBreaks([]);
    commitRecomputedGeometry({
      levels: pipe.levels,
      planes: pipe.planes,
      focusLevelId: nextActiveId,
      assets: [],
      pitchBreaks: [],
      flashingAssignments: [],
      previousFlashingConflicts: [],
      isFacesDirty: false
    });
    setSelectedPlaneId(null);
    setSelectedAssetId(null);
    setSelectedPitchBreakId(null);
    setIsFacesDirty(false);
    setPresetPickState(null);
    clearMultiSelections();
    resetUndoHistory();
    triggerNotice(
      key === 'two_storey_split'
        ? '✓ Loaded 2-Storey Split Roof (2.7 m & 5.4 m Z)'
        : key === 'cascading_terrace'
        ? '✓ Loaded 3-Tier Cascading Terraced Roof'
        : `✓ Loaded ${key.replace(/_/g, ' ')}`
    );
  };

  // Reset the canvas to a blank roof (no outline, no faces).
  const resetToBlankCanvas = (notice = 'Tap canvas points to draw roof') => {
    setSelectedPreset('custom');
    setIsTemplateDropdownOpen(false);
    const blankOutline: RoofOutline = { id: `roof-${Date.now()}`, levelId: 'level-1', points: [], edges: [] };
    const blankLvl: RoofLevel = {
      id: 'level-1',
      code: 'L1',
      name: 'Main Roof',
      eaveHeightM: 2.7,
      outline: blankOutline,
      skeleton: []
    };
    setActiveLevelId('level-1');
    setAssets([]);
    setPitchBreaks([]);
    commitRecomputedGeometry({
      levels: [blankLvl],
      planes: [],
      focusLevelId: 'level-1',
      assets: [],
      pitchBreaks: [],
      flashingAssignments: [],
      previousFlashingConflicts: [],
      isFacesDirty: false
    });
    setSelectedPlaneId(null);
    setSelectedAssetId(null);
    setSelectedPitchBreakId(null);
    setIsFacesDirty(false);
    setPresetPickState(null);
    clearMultiSelections();
    resetUndoHistory();
    setActiveTab('canvas_plan');
    triggerNotice(notice);
  };

  // Clear Canvas to Start Blank
  const handleStartBlank = () => resetToBlankCanvas();

  // A quote can hold the saved model that the Measure screen shows. It cannot
  // be cleared if the quote is locked, or if this view cannot update quotes.
  const quoteHoldsRoofModel = Boolean(activeQuote?.roofPlanModel);
  const quoteModelScopeNote = quoteHoldsRoofModel
    ? `The saved take-off in quote ${activeQuote?.quoteNumber} is removed too.`
    : undefined;
  const clearBlockedReason = !quoteHoldsRoofModel
    ? null
    : !onUpdateQuote
    ? 'Clear is not available in this view. Open the job Measure screen to clear this quote.'
    : activeQuote?.isLocked || activeQuote?.status === 'accepted'
    ? `Clear is not available: quote ${activeQuote?.quoteNumber} is locked. Create a new quote version.`
    : null;

  // Remove the saved roof model and measured area from this job and its quote.
  const handleClearRoofModel = () => {
    if (clearBlockedReason) {
      triggerNotice(clearBlockedReason);
      return;
    }
    if (project?.id) {
      try {
        localStorage.removeItem(getProjectRoofStorageKey(project.id));
      } catch {
        // ignore storage failure
      }
    }
    resetToBlankCanvas('Roof model cleared. Tap canvas points to draw a new roof.');
    setEnvelopeSnapshot(null);
    setEnvelopeHistory([]);
    setFrozenOrderPack(null);
    setLifecycleStage('measuring');
    setMeasureLocked(false);
    const quoteModelCleared = Boolean(activeQuote?.roofPlanModel && onUpdateQuote);
    if (activeQuote && onUpdateQuote && activeQuote.roofPlanModel) {
      const clearedQuote: Quote = { ...activeQuote };
      delete clearedQuote.roofPlanModel;
      onUpdateQuote(clearedQuote);
    }
    if (project && onUpdateProject) {
      const clearedAt = new Date().toISOString();
      const quoteNote = quoteModelCleared
        ? ` Saved take-off in quote ${activeQuote?.quoteNumber} removed too.`
        : '';
      const historyItem: ActivityLogItem = {
        id: `act-clear-${Date.now()}`,
        entityId: project.id,
        entityType: 'project',
        type: 'status_change',
        title: 'Roof model cleared',
        details: `Saved roof model and measured area (${project.roofAreaM2 ?? 0} m²) removed from the job.${quoteNote}`,
        author: profile?.full_name || activeMemberName || 'ApexMap User',
        timestamp: clearedAt.replace('T', ' ').slice(0, 16)
      };
      const cleared: Project = {
        ...project,
        roofAreaM2: 0,
        roofModelClearedAt: clearedAt,
        activityFeed: [historyItem, ...(project.activityFeed || [])]
      };
      delete cleared.roofPlanModel;
      delete cleared.roofMapFacets;
      onUpdateProject(cleared);
    }
    if (project?.id) {
      void logProjectEvent({
        projectId: project.id,
        actorId: supabaseUser?.id || profile?.id,
        actorName: profile?.full_name || activeMemberName,
        type: 'model_cleared',
        title: 'Roof model cleared',
        details: { roof_area_m2_before: project.roofAreaM2 ?? null }
      });
    }
  };

  // Import Custom Outline
  const handleImportOutline = (newOutline: RoofOutline) => {
    setSelectedPreset('custom');
    setIsTemplateDropdownOpen(false);
    const singleLevels = normalizeLevelsFromState(newOutline, [], []);
    let pipe = createRoofPipelineState({ levels: singleLevels, planes: [] });
    pipe = ensureSkeleton(pipe, { mode: 'auto' }).state;
    pipe = ensureFaces(pipe, {
      defaultPitchDeg: configuredDefaultPitchDeg,
      preserveUserDeleted: true
    }).state;
    setActiveLevelId('level-1');
    setAssets([]);
    setPitchBreaks([]);
    commitRecomputedGeometry({
      levels: pipe.levels,
      planes: pipe.planes,
      focusLevelId: 'level-1',
      assets: [],
      pitchBreaks: [],
      flashingAssignments: [],
      previousFlashingConflicts: [],
      isFacesDirty: false
    });
    setSelectedPlaneId(null);
    setIsFacesDirty(false);
    setPresetPickState(null);
    clearMultiSelections();
    resetUndoHistory();
    triggerNotice(`✓ Imported outline (${newOutline.points.length} corners)`);
  };

  const mapTriageOpeningsToAssets = (
    openings: ImportedOpeningItem[],
    targetPlanes: RoofPlane[]
  ): RoofAsset[] => {
    const nonVirtualPlanes = targetPlanes.filter((p) => !p.isVirtualAssetPlane);
    if (nonVirtualPlanes.length === 0 || openings.length === 0) return [];
    const mapped: RoofAsset[] = [];
    openings.forEach((op, idx) => {
      const host =
        nonVirtualPlanes.find((p) => isPointInPolygon(op.center, p.planPolygon)) ??
        nonVirtualPlanes[0];
      if (!host) return;
      mapped.push({
        id: `triage-asset-${idx + 1}`,
        type: op.type === 'skylight' ? 'skylight' : 'chimney',
        planeId: host.id,
        center: { x: op.center.x, y: op.center.y },
        widthM: op.widthM,
        depthM: op.depthM,
        label: op.label || (op.type === 'skylight' ? 'Skylight' : 'Penetration')
      });
    });
    return mapped;
  };

  // Import Confirmed Plan Triage EnvelopeIntent (never silently overwrites an existing aerial seed)
  const handleConfirmPlanTriageImport = (
    imported: ImportedEnvelopeModel,
    _intent?: EnvelopeIntent,
    options?: {
      runTakeoff?: boolean;
      sourceName?: string;
      driveFileId?: string;
      driveWebViewLink?: string;
      driveUploadWarning?: string;
    }
  ) => {
    const activeAerial = project?.roofPlanModel?.aerialMeasure || activeQuote?.roofPlanModel?.aerialMeasure;
    const hasExistingModel =
      planes.length > 0 || levels.some((l) => l.outline.points.length >= 3);
    if (activeAerial && hasExistingModel) {
      const aerialFootprintM2 =
        Number(activeAerial.aerialProvenance?.footprintAreaM2 || 0) ||
        levels.reduce((sum, lvl) => sum + getOutlineFootprintAreaM2(lvl.outline), 0);
      const incomingFootprintM2 =
        (_intent?.bodies || []).reduce((sum, b) => sum + (b.areaM2 || 0), 0) ||
        [imported.level, ...(imported.additionalLevels || [])].reduce(
          (sum, lvl) => sum + getOutlineFootprintAreaM2(lvl.outline),
          0
        );
      const pitchForEstimate = imported.defaultPitchDeg || activeAerial.assumedPitchDeg || 25;
      const cosPitch = Math.max(0.4, Math.cos((pitchForEstimate * Math.PI) / 180));
      const incomingPlanSlopedM2 = +(incomingFootprintM2 / cosPitch).toFixed(1);
      const comparison = compareAerialVsPlanArea(
        aerialFootprintM2,
        incomingPlanSlopedM2,
        activeAerial.assumedPitchDeg || pitchForEstimate
      );
      setIsPlanTriageOpen(false);
      setPendingPlanOverwriteCheck({
        imported,
        intent: _intent,
        options,
        comparison
      });
      return;
    }

    executePlanTriageImport(imported, _intent, options);
  };

  const executePlanTriageImport = (
    imported: ImportedEnvelopeModel,
    _intent?: EnvelopeIntent,
    options?: {
      runTakeoff?: boolean;
      sourceName?: string;
      driveFileId?: string;
      driveWebViewLink?: string;
      driveUploadWarning?: string;
    }
  ) => {
    setSelectedPreset('custom');
    setIsTemplateDropdownOpen(false);
    setIsPlanTriageOpen(false);

    const recordPlanTriagePersistence = (areaOverrideM2?: number) => {
      const triageMeta = {
        sourceName: options?.sourceName || null,
        importedAt: new Date().toISOString(),
        selectedPage: _intent?.selectedPage ?? null,
        scale: _intent?.scale ?? null,
        bodyCount: _intent?.bodies.length ?? 1,
        roofProfileFamily: imported.roofProfileFamily,
        windZone: imported.windZone,
        driveFileId: options?.driveFileId ?? null,
        driveWebViewLink: options?.driveWebViewLink ?? null
      };

      if (project && onUpdateProject) {
        onUpdateProject({
          ...project,
          ...(areaOverrideM2 && areaOverrideM2 > 0
            ? { roofAreaM2: +areaOverrideM2.toFixed(1) }
            : {}),
          roofPlanModel: {
            ...(project.roofPlanModel || {}),
            planTriageImport: triageMeta
          }
        });
      }

      if (project?.id) {
        void logProjectEvent({
          projectId: project.id,
          actorId: supabaseUser?.id || profile?.id,
          actorName: profile?.full_name || activeMemberName,
          type: 'plan_imported',
          title: `Plan Triage imported${options?.sourceName ? ` (${options.sourceName})` : ''}`,
          relatedFileId: options?.driveFileId ?? null,
          details: {
            source_name: options?.sourceName ?? null,
            selected_page: _intent?.selectedPage ?? null,
            scale: _intent?.scale ?? null,
            body_count: _intent?.bodies.length ?? 1,
            pitch_deg: imported.defaultPitchDeg,
            run_takeoff: Boolean(options?.runTakeoff),
            drive_file_id: options?.driveFileId ?? null
          }
        });
      }
    };

    // Offset any detached secondary bodies cleanly to the right of the primary roof footprint
    const primaryXs = imported.level.outline.points.map((p) => p.x);
    let cursorX = (primaryXs.length > 0 ? Math.max(...primaryXs) : 12) + 2.5;
    const offsetLevelX = (lvl: RoofLevel, dx: number): RoofLevel => {
      const shiftPt = (p: Point2D): Point2D => ({ x: +(p.x + dx).toFixed(3), y: p.y });
      return {
        ...lvl,
        outline: {
          ...lvl.outline,
          points: lvl.outline.points.map(shiftPt),
          edges: lvl.outline.edges.map((e) => ({
            ...e,
            from: shiftPt(e.from),
            to: shiftPt(e.to)
          })),
          ...(lvl.outline.holes
            ? {
                holes: lvl.outline.holes.map((h) => ({
                  ...h,
                  points: h.points.map(shiftPt),
                  edges: h.edges.map((e) => ({
                    ...e,
                    from: shiftPt(e.from),
                    to: shiftPt(e.to)
                  }))
                }))
              }
            : {})
        },
        skeleton: lvl.skeleton.map((s) => ({
          ...s,
          from: shiftPt(s.from),
          to: shiftPt(s.to)
        }))
      };
    };

    const positionedAdditional = (imported.additionalLevels || []).map((lvl) => {
      const xs = lvl.outline.points.map((p) => p.x);
      const minX = xs.length > 0 ? Math.min(...xs) : 0;
      const maxX = xs.length > 0 ? Math.max(...xs) : 6;
      const dx = cursorX - minX;
      cursorX += maxX - minX + 2.5;
      return offsetLevelX(lvl, dx);
    });

    const nextLevels = [imported.level, ...positionedAdditional];

    setActiveLevelId(imported.level.id);
    setAssets([]);
    setPitchBreaks([]);
    setRoofProfileFamily(imported.roofProfileFamily);
    setWindZoneCode(imported.windZone);
    setVentedRidge(imported.ventedRidge);
    setSelectedPlaneId(null);
    setSelectedAssetId(null);
    setSelectedPitchBreakId(null);
    setIsFacesDirty(false);
    setPresetPickState(null);
    clearMultiSelections();
    resetUndoHistory();

    if (options?.runTakeoff) {
      try {
        const pipeState = createRoofPipelineState({
          levels: nextLevels,
          planes: [],
          layout: null
        });
        let res = runTakeoffPlaybook(pipeState, {
          sheetSpec,
          sheetOrderMode,
          defaultPitchDeg: imported.defaultPitchDeg,
          preserveUserDeleted: true,
          assets: [],
          pitchBreaks: [],
          wallPlan,
          project,
          flashingContext: {
            ...flashingRuleContext,
            windZone: imported.windZone,
            roofProfileFamily: imported.roofProfileFamily,
            ventedRidge: imported.ventedRidge
          },
          libraryProfiles,
          ruleSet: effectiveRuleSet,
          existingAssignments: [],
          locked: false
        });

        let mappedAssets: RoofAsset[] = [];
        if (res.ok && imported.openings.length > 0) {
          mappedAssets = mapTriageOpeningsToAssets(imported.openings, res.state.planes);
          if (mappedAssets.length > 0) {
            res = runTakeoffPlaybook(res.state, {
              sheetSpec,
              sheetOrderMode,
              defaultPitchDeg: imported.defaultPitchDeg,
              preserveUserDeleted: true,
              assets: mappedAssets,
              pitchBreaks: [],
              wallPlan,
              project,
              flashingContext: {
                ...flashingRuleContext,
                windZone: imported.windZone,
                roofProfileFamily: imported.roofProfileFamily,
                ventedRidge: imported.ventedRidge
              },
              libraryProfiles,
              ruleSet: effectiveRuleSet,
              existingAssignments: res.assignments,
              locked: false
            });
          }
        }

        if (res.ok) {
          setAssets(mappedAssets);
          const recomputed = commitRecomputedGeometry({
            levels: res.state.levels,
            planes: res.state.planes,
            focusLevelId: imported.level.id,
            assets: mappedAssets,
            pitchBreaks: [],
            flashingAssignments: res.assignments,
            previousFlashingConflicts: [],
            isFacesDirty: false
          });
          setActiveTab('layout_results');
          const truthfulAreaM2 = computeTruthfulRoofAreaM2(recomputed.planes);
          recordPlanTriagePersistence(truthfulAreaM2);
          const firstConflict =
            recomputed.eaveHeightConflicts[0]?.message || recomputed.pitchConflicts[0]?.message;
          triggerNotice(
            `✓ Imported & built takeoff: ${recomputed.planes.length} faces · ${truthfulAreaM2.toFixed(1)} m²${
              mappedAssets.length > 0 ? ` · ${mappedAssets.length} openings` : ''
            }${options?.driveFileId ? ' · Saved to Drive' : ''}${
              firstConflict ? ` · ⚠ ${firstConflict}` : ''
            }`
          );
          return;
        }
      } catch (err) {
        setIsFacesDirty(true);
        commitRecomputedGeometry({
          levels: nextLevels,
          planes: [],
          focusLevelId: imported.level.id,
          assets: [],
          pitchBreaks: [],
          flashingAssignments: [],
          previousFlashingConflicts: [],
          isFacesDirty: true,
          skipLayout: true
        });
        recordPlanTriagePersistence();
        triggerNotice(
          `✓ Imported envelope (${imported.level.outline.points.length} corners); takeoff paused: ${
            err instanceof Error ? err.message : 'check geometry'
          }`
        );
        setActiveTab('canvas_plan');
        return;
      }
    }

    commitRecomputedGeometry({
      levels: nextLevels,
      planes: [],
      focusLevelId: imported.level.id,
      assets: [],
      pitchBreaks: [],
      flashingAssignments: [],
      previousFlashingConflicts: [],
      isFacesDirty: true,
      skipLayout: true
    });
    setIsFacesDirty(true);
    recordPlanTriagePersistence();
    setActiveTab('canvas_plan');
    const bodySuffix = nextLevels.length > 1 ? `, ${nextLevels.length} bodies` : '';
    const openingSuffix =
      imported.openings.length > 0 ? `, ${imported.openings.length} openings detected` : '';
    const partialPrefix = imported.isBestEffortPartial
      ? `⚠ Best-effort partial import (${imported.importWarnings?.[0] ?? 'verify outline & scale'}) · `
      : '✓ Imported Plan Triage envelope ';
    triggerNotice(
      `${partialPrefix}(${imported.level.outline.points.length} corners${bodySuffix}, ${imported.defaultPitchDeg} ° pitch${openingSuffix})${
        options?.driveFileId ? ' · Saved to Drive' : ''
      }`
    );
  };

  // Seed ExactRoofing from LINZ Aerial Intelligence (reuses same EnvelopeIntent + takeoff pipeline)
  const handleConfirmAerialImport = (
    imported: ImportedEnvelopeModel,
    intent: EnvelopeIntent,
    options?: {
      runTakeoff?: boolean;
      typology?: AerialTypologyTemplate;
      regionId?: string | null;
      regionName?: string | null;
      confidenceTier?: AerialConfidenceTier;
      confidenceScore?: number;
      footprintClass?: FootprintClass;
      typologyAuto?: AerialTypologyTemplate | null;
      typologyChangedFromAuto?: boolean;
      autoSeeded?: boolean;
      overriddenAfterAutoSeed?: boolean;
      elapsedLocateToImportMs?: number | null;
      driveSnapshotFileId?: string;
      driveSnapshotLink?: string;
      driveGeoJsonFileId?: string;
      driveWarning?: string;
    }
  ) => {
    setSelectedPreset('custom');
    setIsTemplateDropdownOpen(false);
    setIsAerialModalOpen(false);

    const recordAerialPersistence = (areaOverrideM2?: number) => {
      const aerialMeta = {
        intakeSource: 'linz_aerial' as const,
        importedAt: new Date().toISOString(),
        bodyCount: intent.bodies.length,
        roofProfileFamily: imported.roofProfileFamily,
        windZone: imported.windZone,
        assumedPitchDeg: imported.defaultPitchDeg,
        typology: options?.typology || intent.aerialProvenance?.typology || 'hipped',
        regionId: options?.regionId ?? null,
        regionName: options?.regionName ?? null,
        confidenceTier: options?.confidenceTier ?? null,
        confidenceScore: options?.confidenceScore ?? null,
        footprintClass: options?.footprintClass ?? null,
        typologyAuto: options?.typologyAuto ?? null,
        typologyChangedFromAuto: Boolean(options?.typologyChangedFromAuto),
        autoSeeded: Boolean(options?.autoSeeded),
        overriddenAfterAutoSeed: Boolean(options?.overriddenAfterAutoSeed),
        elapsedLocateToImportMs: options?.elapsedLocateToImportMs ?? null,
        pitchedSurfaceAreaM2: intent.aerialProvenance?.pitchedSurfaceAreaM2 ?? null,
        searchRadiusM: intent.aerialProvenance?.searchRadiusM ?? null,
        aerialProvenance: intent.aerialProvenance || null,
        driveSnapshotFileId: options?.driveSnapshotFileId ?? null,
        driveSnapshotLink: options?.driveSnapshotLink ?? null,
        driveGeoJsonFileId: options?.driveGeoJsonFileId ?? null
      };

      if (project && onUpdateProject) {
        onUpdateProject({
          ...project,
          ...(areaOverrideM2 && areaOverrideM2 > 0
            ? { roofAreaM2: +areaOverrideM2.toFixed(1) }
            : intent.aerialProvenance?.pitchedSurfaceAreaM2
            ? { roofAreaM2: +intent.aerialProvenance.pitchedSurfaceAreaM2.toFixed(1) }
            : intent.aerialProvenance?.footprintAreaM2
            ? { roofAreaM2: +intent.aerialProvenance.footprintAreaM2.toFixed(1) }
            : {}),
          roofPlanModel: {
            ...(project.roofPlanModel || {}),
            aerialMeasure: aerialMeta
          }
        });
      }

      if (project?.id) {
        void logProjectEvent({
          projectId: project.id,
          actorId: supabaseUser?.id || profile?.id,
          actorName: profile?.full_name || activeMemberName,
          type: 'aerial_measure_seeded',
          title: `LINZ Aerial roof seeded (${intent.aerialProvenance?.footprintAreaM2 ?? 0} m² footprint, ${imported.defaultPitchDeg} ° assumed pitch)`,
          relatedFileId: options?.driveSnapshotFileId ?? options?.driveGeoJsonFileId ?? null,
          details: {
            outline_ids: intent.aerialProvenance?.selectedOutlineIds ?? [],
            outline_source: intent.aerialProvenance?.outlineSource ?? 'linz_layer_101290',
            outline_vintage: intent.aerialProvenance?.outlineVintage ?? null,
            footprint_area_m2: intent.aerialProvenance?.footprintAreaM2 ?? null,
            pitched_surface_area_m2: intent.aerialProvenance?.pitchedSurfaceAreaM2 ?? null,
            search_radius_m: intent.aerialProvenance?.searchRadiusM ?? null,
            pitch_deg: imported.defaultPitchDeg,
            typology: options?.typology ?? 'hipped',
            typology_auto: options?.typologyAuto ?? null,
            typology_changed_from_auto: Boolean(options?.typologyChangedFromAuto),
            footprint_class: options?.footprintClass ?? null,
            region_id: options?.regionId ?? null,
            region_name: options?.regionName ?? null,
            confidence_tier: options?.confidenceTier ?? null,
            confidence_score: options?.confidenceScore ?? null,
            auto_seeded: Boolean(options?.autoSeeded),
            overridden_after_auto_seed: Boolean(options?.overriddenAfterAutoSeed),
            elapsed_locate_to_import_ms: options?.elapsedLocateToImportMs ?? null,
            run_takeoff: Boolean(options?.runTakeoff),
            drive_snapshot_file_id: options?.driveSnapshotFileId ?? null
          }
        });
        void logProjectEvent({
          projectId: project.id,
          actorId: supabaseUser?.id || profile?.id,
          actorName: profile?.full_name || activeMemberName,
          type: 'aerial_imported',
          title: `Imported aerial roof envelope (${intent.aerialProvenance?.selectedOutlineIds?.length ?? 1} outline(s))`,
          relatedFileId: options?.driveSnapshotFileId ?? options?.driveGeoJsonFileId ?? null,
          details: {
            outline_ids: intent.aerialProvenance?.selectedOutlineIds ?? [],
            outline_source: intent.aerialProvenance?.outlineSource ?? 'linz_layer_101290',
            footprint_area_m2: intent.aerialProvenance?.footprintAreaM2 ?? null,
            typology: options?.typology ?? 'hipped',
            typology_auto: options?.typologyAuto ?? null,
            typology_changed_from_auto: Boolean(options?.typologyChangedFromAuto),
            footprint_class: options?.footprintClass ?? null,
            region_id: options?.regionId ?? null,
            region_name: options?.regionName ?? null,
            confidence_tier: options?.confidenceTier ?? null,
            confidence_score: options?.confidenceScore ?? null,
            auto_seeded: Boolean(options?.autoSeeded),
            overridden_after_auto_seed: Boolean(options?.overriddenAfterAutoSeed),
            elapsed_locate_to_import_ms: options?.elapsedLocateToImportMs ?? null,
            run_takeoff: Boolean(options?.runTakeoff)
          }
        });
      }
    };

    const prepareBodyLevel = (lvl: RoofLevel): RoofLevel => {
      if (!options?.typology || options.typology === 'envelope_only') {
        return lvl;
      }
      // Preserve deterministic skeleton/edges already resolved by linzGeometry.ts
      if (lvl.skeleton.length > 0 || options.typology === 'mono') {
        return lvl;
      }
      const presetMode: 'hipped' | 'gable' | 'mono' =
        options.typology === 'l_shape_gable' || options.typology === 't_shape' || options.typology === 'gable'
          ? 'gable'
          : 'hipped';
      const res = applyRoofStylePreset(lvl.outline, presetMode);
      return { ...lvl, outline: res.outline, skeleton: res.skeleton };
    };

    const primaryLvl = prepareBodyLevel(imported.level);
    const primaryXs = primaryLvl.outline.points.map((p) => p.x);
    let cursorX = (primaryXs.length > 0 ? Math.max(...primaryXs) : 12) + 2.5;
    const offsetLevelX = (lvl: RoofLevel, dx: number): RoofLevel => {
      const shiftPt = (p: Point2D): Point2D => ({ x: +(p.x + dx).toFixed(3), y: p.y });
      return {
        ...lvl,
        outline: {
          ...lvl.outline,
          points: lvl.outline.points.map(shiftPt),
          edges: lvl.outline.edges.map((e) => ({
            ...e,
            from: shiftPt(e.from),
            to: shiftPt(e.to)
          })),
          ...(lvl.outline.holes
            ? {
                holes: lvl.outline.holes.map((h) => ({
                  ...h,
                  points: h.points.map(shiftPt),
                  edges: h.edges.map((e) => ({
                    ...e,
                    from: shiftPt(e.from),
                    to: shiftPt(e.to)
                  }))
                }))
              }
            : {})
        },
        skeleton: lvl.skeleton.map((s) => ({
          ...s,
          from: shiftPt(s.from),
          to: shiftPt(s.to)
        }))
      };
    };

    const positionedAdditional = (imported.additionalLevels || []).map((rawLvl) => {
      const lvl = prepareBodyLevel(rawLvl);
      const xs = lvl.outline.points.map((p) => p.x);
      const minX = xs.length > 0 ? Math.min(...xs) : 0;
      const maxX = xs.length > 0 ? Math.max(...xs) : 6;
      const dx = cursorX - minX;
      cursorX += maxX - minX + 2.5;
      return offsetLevelX(lvl, dx);
    });

    const nextLevels = [primaryLvl, ...positionedAdditional];

    setActiveLevelId(primaryLvl.id);
    setAssets([]);
    setPitchBreaks([]);
    setRoofProfileFamily(imported.roofProfileFamily);
    setWindZoneCode(imported.windZone);
    setVentedRidge(imported.ventedRidge);
    setSelectedPlaneId(null);
    setSelectedAssetId(null);
    setSelectedPitchBreakId(null);
    setIsFacesDirty(false);
    setPresetPickState(null);
    clearMultiSelections();
    resetUndoHistory();

    if (options?.runTakeoff) {
      try {
        const pipeState = createRoofPipelineState({
          levels: nextLevels,
          planes: [],
          layout: null
        });
        const res = runTakeoffPlaybook(pipeState, {
          sheetSpec,
          sheetOrderMode,
          defaultPitchDeg: imported.defaultPitchDeg,
          preserveUserDeleted: true,
          assets: [],
          pitchBreaks: [],
          wallPlan,
          project,
          flashingContext: {
            ...flashingRuleContext,
            windZone: imported.windZone,
            roofProfileFamily: imported.roofProfileFamily,
            ventedRidge: imported.ventedRidge
          },
          libraryProfiles,
          ruleSet: effectiveRuleSet,
          existingAssignments: [],
          locked: false
        });

        if (res.ok) {
          const recomputed = commitRecomputedGeometry({
            levels: res.state.levels,
            planes: res.state.planes,
            focusLevelId: primaryLvl.id,
            assets: [],
            pitchBreaks: [],
            flashingAssignments: res.assignments,
            previousFlashingConflicts: [],
            isFacesDirty: false
          });
          setActiveTab('layout_results');
          const truthfulAreaM2 = computeTruthfulRoofAreaM2(recomputed.planes);
          recordAerialPersistence(truthfulAreaM2);
          const firstConflict =
            recomputed.eaveHeightConflicts[0]?.message || recomputed.pitchConflicts[0]?.message;
          triggerNotice(
            `✓ LINZ Aerial takeoff: ${recomputed.planes.length} faces · ${truthfulAreaM2.toFixed(1)} m² (${imported.defaultPitchDeg} ° pitch assumed — confirm on site)${
              options?.driveSnapshotFileId ? ' · Snapshot saved to Drive' : ''
            }${firstConflict ? ` · ⚠ ${firstConflict}` : ''}`
          );
          return;
        }
      } catch (err) {
        setIsFacesDirty(true);
        commitRecomputedGeometry({
          levels: nextLevels,
          planes: [],
          focusLevelId: primaryLvl.id,
          assets: [],
          pitchBreaks: [],
          flashingAssignments: [],
          previousFlashingConflicts: [],
          isFacesDirty: true,
          skipLayout: true
        });
        recordAerialPersistence();
        triggerNotice(
          `✓ Seeded LINZ Aerial envelope; takeoff paused: ${
            err instanceof Error ? err.message : 'check geometry'
          }`
        );
        setActiveTab('canvas_plan');
        return;
      }
    }

    commitRecomputedGeometry({
      levels: nextLevels,
      planes: [],
      focusLevelId: primaryLvl.id,
      assets: [],
      pitchBreaks: [],
      flashingAssignments: [],
      previousFlashingConflicts: [],
      isFacesDirty: true,
      skipLayout: true
    });
    setIsFacesDirty(true);
    recordAerialPersistence();
    setActiveTab('canvas_plan');
    const bodySuffix = nextLevels.length > 1 ? `, ${nextLevels.length} structures` : '';
    triggerNotice(
      `✓ Seeded LINZ Aerial envelope (${primaryLvl.outline.points.length} corners${bodySuffix}, ${imported.defaultPitchDeg} ° pitch assumed — confirm on site)${
        options?.driveSnapshotFileId ? ' · Snapshot saved to Drive' : ''
      }`
    );
  };

  const activeAerialMeasure =
    project?.roofPlanModel?.aerialMeasure || activeQuote?.roofPlanModel?.aerialMeasure || null;

  const handleSnapEavesToLinzOutline = () => {
    if (isReadOnlyGeometry) return;
    const baselineBodies = activeAerialMeasure?.aerialProvenance?.baselineBodies as
      | Array<{
          id: string;
          outline: { x: number; y: number }[];
          holes?: { x: number; y: number }[][];
        }>
      | undefined;
    if (!baselineBodies || baselineBodies.length === 0) {
      triggerNotice('No stored LINZ baseline outline found on this job');
      return;
    }
    pushUndoSnapshot();

    // Preserve secondary level X spacing if multi-body levels were placed side-by-side
    let cursorX = 0;
    const snappedLevels = levels.map((lvl, idx) => {
      const base = baselineBodies[idx] || baselineBodies.find((b) => b.id === lvl.id);
      if (!base || base.outline.length < 3) return lvl;

      const xs = base.outline.map((p) => p.x);
      const minX = Math.min(...xs);
      const maxX = Math.max(...xs);
      const dx = idx === 0 ? 0 : cursorX - minX;
      cursorX = idx === 0 ? maxX + 2.5 : cursorX + (maxX - minX) + 2.5;

      const nextPoints = base.outline.map((p) => ({ x: +(p.x + dx).toFixed(3), y: p.y }));
      const nextEdges = nextPoints.map((pt, edgeIdx) => {
        const nextPt = nextPoints[(edgeIdx + 1) % nextPoints.length];
        const prevEdge = lvl.outline.edges[edgeIdx];
        return {
          id: prevEdge?.id || `edge-${lvl.id}-out-${edgeIdx + 1}`,
          from: { x: pt.x, y: pt.y },
          to: { x: nextPt.x, y: nextPt.y },
          type: prevEdge?.type || 'outline',
          levelId: lvl.id,
          ...(prevEdge?.eaveHeightM !== undefined ? { eaveHeightM: prevEdge.eaveHeightM } : {}),
          ...(prevEdge?.hasWall ? { hasWall: true } : {})
        };
      });

      const nextHoles = (base.holes || []).map((hRing, hIdx) => {
        const shiftedHole = hRing.map((p) => ({ x: +(p.x + dx).toFixed(3), y: p.y }));
        return {
          id: `${lvl.id}-hole-${hIdx + 1}`,
          points: shiftedHole,
          edges: shiftedHole.map((pt, eIdx) => {
            const nextPt = shiftedHole[(eIdx + 1) % shiftedHole.length];
            return {
              id: `edge-${lvl.id}-hole-${hIdx + 1}-${eIdx + 1}`,
              from: { x: pt.x, y: pt.y },
              to: { x: nextPt.x, y: nextPt.y },
              type: 'outline' as const,
              eaveHeightM: lvl.eaveHeightM,
              levelId: lvl.id
            };
          })
        };
      });

      const nextOutline = {
        ...lvl.outline,
        points: nextPoints,
        edges: nextEdges,
        ...(nextHoles.length > 0 ? { holes: nextHoles } : {})
      };
      const rebuiltSkel =
        lvl.skeleton.length > 0
          ? ensureSkeleton(
              createRoofPipelineState({
                levels: [{ ...lvl, outline: nextOutline, skeleton: [] }],
                planes: []
              }),
              { mode: 'auto', targetLevelIds: [lvl.id] }
            ).state.levels[0].skeleton
          : [];
      return {
        ...lvl,
        outline: nextOutline,
        skeleton: rebuiltSkel
      };
    });

    const pitch = Number(activeAerialMeasure?.assumedPitchDeg) || 25;
    applyLevelsUpdate(snappedLevels, planes, pitch, activeLevelId);
    triggerNotice('✓ Snapped outer eaves back to LINZ Layer 101290 outline');
  };

  const handleResetToAerialTypologySeed = () => {
    if (isReadOnlyGeometry || !activeAerialMeasure) return;
    pushUndoSnapshot();
    const typology: AerialTypologyTemplate = activeAerialMeasure.typology || 'hipped';
    const pitch = Number(activeAerialMeasure.assumedPitchDeg) || 25;

    const resetLevels = levels.map((lvl) => {
      const pts = lvl.outline.points;
      if (pts.length < 3) return lvl;
      const holePts = (lvl.outline.holes || []).map((h) => h.points);
      const seeded = resolveTypologySeedForMetreBody({
        outline: pts,
        holes: holePts,
        typology,
        pitchDeg: pitch,
        eaveHeightM: lvl.eaveHeightM,
        levelId: lvl.id
      });
      const nextEdges = seeded.outline.map((pt, idx) => {
        const nextPt = seeded.outline[(idx + 1) % seeded.outline.length];
        const eMeta = seeded.edges[idx];
        const engineType =
          eMeta?.type === 'eave'
            ? 'outline'
            : eMeta?.type === 'gable'
            ? 'verge'
            : eMeta?.type === 'apron'
            ? 'apron'
            : eMeta?.type === 'wall'
            ? 'wall'
            : 'unclassified';
        return {
          id: lvl.outline.edges[idx]?.id || `edge-${lvl.id}-out-${idx + 1}`,
          from: { x: pt.x, y: pt.y },
          to: { x: nextPt.x, y: nextPt.y },
          type: engineType as PlanEdge['type'],
          levelId: lvl.id,
          ...(typeof eMeta?.eaveHeightM === 'number' ? { eaveHeightM: eMeta.eaveHeightM } : {})
        };
      });
      const nextSkel = seeded.skeleton.map((s, sIdx) => ({
        id: `aerial-reset-${lvl.id}-${sIdx + 1}`,
        from: { x: s.from.x, y: s.from.y },
        to: { x: s.to.x, y: s.to.y },
        suggestedType: s.type,
        levelId: lvl.id
      }));
      return {
        ...lvl,
        outline: {
          ...lvl.outline,
          edges: nextEdges
        },
        skeleton: nextSkel
      };
    });

    applyLevelsUpdate(resetLevels, [], pitch, activeLevelId);
    triggerNotice(`✓ Reset roof lines to ${typology.replace(/_/g, ' ')} seed (${pitch} ° assumed)`);
  };

  const renderAerialSeedStatusBar = () => {
    if (!activeAerialMeasure) return null;
    const prov = activeAerialMeasure.aerialProvenance;
    const footprintM2 =
      Number(prov?.footprintAreaM2 || 0) ||
      +levels.reduce((s, l) => s + getOutlineFootprintAreaM2(l.outline), 0).toFixed(1);
    const pitch = Number(activeAerialMeasure.assumedPitchDeg || prov?.assumedPitchDeg || 25);
    const modeledSlopedM2 =
      planes.length > 0
        ? computeTruthfulRoofAreaM2(planes)
        : Number(prov?.pitchedSurfaceAreaM2 || 0) ||
          +(footprintM2 / Math.max(0.4, Math.cos((pitch * Math.PI) / 180))).toFixed(1);
    const typologyLabel = String(activeAerialMeasure.typology || 'hipped').replace(/_/g, ' ');
    const hasBaseline = Boolean(prov?.baselineBodies && prov.baselineBodies.length > 0);

    return (
      <div className="mb-1.5 px-3 py-1.5 rounded-lg border border-warning/30 bg-surface flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-ink min-w-0">
          <span className="font-semibold text-warning whitespace-nowrap">
            Aerial seed ({typologyLabel})
          </span>
          <span className="text-muted">·</span>
          <span className="font-mono tabular-nums text-ink whitespace-nowrap">
            {footprintM2.toFixed(1)} m² footprint vs {modeledSlopedM2.toFixed(1)} m² pitched ({pitch} ° assumed)
          </span>
          <span className="text-muted">·</span>
          <span className="text-muted">
            Pitch &amp; planes user-confirmed · Not survey accurate
          </span>
        </div>

        {!isReadOnlyGeometry && (
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {hasBaseline && (
              <button
                type="button"
                onClick={handleSnapEavesToLinzOutline}
                className="px-2 py-1 rounded border border-line bg-raised hover:bg-sunken text-[11px] font-medium text-cobalt cursor-pointer whitespace-nowrap"
              >
                Snap Eaves to LINZ
              </button>
            )}
            <button
              type="button"
              onClick={handleResetToAerialTypologySeed}
              className="px-2 py-1 rounded border border-line bg-raised hover:bg-sunken text-[11px] font-medium text-ink cursor-pointer whitespace-nowrap"
            >
              Reset Seed
            </button>
            <button
              type="button"
              onClick={() => setIsAerialModalOpen(true)}
              className="px-2 py-1 rounded border border-line bg-raised hover:bg-sunken text-[11px] font-medium text-ink cursor-pointer whitespace-nowrap"
            >
              Aerial Studio
            </button>
          </div>
        )}
      </div>
    );
  };

  const renderPlanOverwriteGuardModal = () => {
    if (!pendingPlanOverwriteCheck) return null;
    const { comparison, imported, intent, options } = pendingPlanOverwriteCheck;
    return (
      <div
        className="fixed inset-0 z-[120] bg-ink/40  flex items-center justify-center p-4"
        onClick={() => setPendingPlanOverwriteCheck(null)}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-md bg-surface border border-warning/30 rounded-xl p-5 space-y-4 shadow-none text-ink"
        >
          <div className="space-y-1">
            <div className="text-xs font-semibold uppercase tracking-wider text-warning">
              Existing Aerial Roof Detected
            </div>
            <h3 className="text-base font-bold text-ink">
              Replace aerial seed with architectural plans?
            </h3>
            <p className="text-xs text-ink-2 leading-relaxed">
              This job already has a LINZ Aerial model. Review the area comparison before replacing
              the current roof geometry and takeoff.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2 rounded-lg border border-line bg-paper p-3 text-xs">
            <div>
              <div className="text-[11px] text-muted">Existing Aerial</div>
              <div className="font-mono tabular-nums font-semibold text-ink mt-0.5">
                {comparison.aerialFootprintM2.toFixed(1)} m² plan
              </div>
              <div className="font-mono tabular-nums text-[11px] text-muted">
                {comparison.aerialPitchAdjustedM2.toFixed(1)} m² pitched
              </div>
            </div>
            <div>
              <div className="text-[11px] text-muted">Incoming Plans</div>
              <div className="font-mono tabular-nums font-semibold text-cobalt mt-0.5">
                {comparison.planAreaM2.toFixed(1)} m² pitched
              </div>
              <div
                className={`font-mono tabular-nums text-[11px] ${
                  comparison.severity === 'major_mismatch'
                    ? 'text-danger'
                    : comparison.severity === 'minor_diff'
                    ? 'text-warning'
                    : 'text-success'
                }`}
              >
                {comparison.deltaM2 >= 0 ? '+' : ''}
                {comparison.deltaM2} m² ({comparison.deltaPct}%)
              </div>
            </div>
          </div>

          <p className="text-xs text-ink-2">{comparison.summary}</p>

          <div className="flex items-center justify-end gap-2 pt-1 border-t border-line">
            <button
              type="button"
              onClick={() => {
                setPendingPlanOverwriteCheck(null);
                triggerNotice('Kept existing Aerial model — architectural plan import cancelled');
              }}
              className="px-3.5 py-2 rounded-lg bg-raised hover:bg-sunken text-ink text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              Keep Aerial Model
            </button>
            <button
              type="button"
              onClick={() => {
                setPendingPlanOverwriteCheck(null);
                executePlanTriageImport(imported, intent, options);
              }}
              className="px-4 py-2 rounded-lg bg-cobalt hover:bg-cobalt-hover text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              Replace with Plans
            </button>
          </div>
        </div>
      </div>
    );
  };

  // Delete single or multiple roof faces cleanly (persists across subsequent unrelated edits; lines remain untouched)
  const handleDeletePlanes = (planeIds: string[]) => {
    if (isReadOnlyGeometry || planeIds.length === 0) return;
    pushUndoSnapshot();
    const idSet = new Set(planeIds);
    const pipeRes = deletePlanesViaPipeline(
      createRoofPipelineState({ levels, planes, dirty: { faces: false } }),
      planeIds
    );
    const nextAssets = assets.filter((a) => !idSet.has(a.planeId));
    const nextBreaks = pitchBreaks.filter((pb) => !idSet.has(pb.planeId));
    setAssets(nextAssets);
    setPitchBreaks(nextBreaks);
    commitRecomputedGeometry({
      levels: pipeRes.levels,
      planes: pipeRes.planes,
      assets: nextAssets,
      pitchBreaks: nextBreaks,
      isFacesDirty
    });
    if (selectedPlaneId && idSet.has(selectedPlaneId)) {
      setSelectedPlaneId(null);
    }
    setSelectedPlaneIds((prev) => prev.filter((id) => !idSet.has(id)));
    if (startPlaneId && idSet.has(startPlaneId)) {
      setStartPlaneId(null);
      setSiteOverride(undefined);
    }
    triggerNotice(
      planeIds.length === 1
        ? 'Roof face removed (outline & roof lines kept)'
        : `Removed ${planeIds.length} roof faces (outline & roof lines kept)`
    );
  };

  const handleCancelPipelineBuild = () => {
    pipelineBuildAbortRef.current?.abort();
    pipelineBuildAbortRef.current = null;
    setPipelineBuildStatus(null);
    triggerNotice('Build cancelled');
  };

  // First-class Courtyard / Void Ring Addition & Removal
  const handleAddCourtyardHole = (levelId: string, holePoints: Point2D[]): boolean => {
    if (isReadOnlyGeometry) return false;
    if (holePoints.length < 3) {
      triggerNotice('Void must sit inside the roof.');
      return false;
    }
    const centroid = polygonCentroid(holePoints);
    const enclosingLvl =
      levels.find(
        (l) => l.id === levelId && l.outline.points.length >= 3 && isPointInPolygon(centroid, l.outline.points)
      ) ||
      levels.find((l) => l.outline.points.length >= 3 && isPointInPolygon(centroid, l.outline.points));
    if (!enclosingLvl) {
      triggerNotice('Void must sit inside the roof.');
      return false;
    }
    const res = tryAddCourtyardHoleToLevel(enclosingLvl, holePoints, {
      initialEdgeType: 'wall',
      hasWall: true
    });
    if (!res.ok) {
      triggerNotice(res.error || 'Void must sit inside the roof.');
      return false;
    }
    pushUndoSnapshot();
    const nextLevels = levels.map((l) =>
      l.id === enclosingLvl.id ? res.level : l
    );
    setLayoutResult(null);
    if (planes.length > 0) {
      applyLevelsUpdate(nextLevels, planes, configuredDefaultPitchDeg, enclosingLvl.id);
    } else {
      commitRecomputedGeometry({
        levels: nextLevels,
        planes: [],
        focusLevelId: enclosingLvl.id,
        isFacesDirty: true,
        skipLayout: true
      });
      setIsFacesDirty(true);
    }
    triggerNotice('✓ Added Courtyard Void (no roof inside cutout — perimeter walls linked)');
    return true;
  };

  const handleRemoveCourtyardHole = (levelId: string, holeId: string) => {
    if (isReadOnlyGeometry) return;
    const targetLvl = levels.find((l) => l.id === levelId) || focusedLevel;
    const removedHole = (targetLvl.outline.holes || []).find((h) => h.id === holeId);
    if (!removedHole) return;
    pushUndoSnapshot();
    const removedEdgeIds = new Set(removedHole.edges.map((e) => e.id));
    const nextLevels = levels.map((l) =>
      l.id === targetLvl.id
        ? { ...l, outline: removeCourtyardHoleFromOutline(l.outline, holeId) }
        : l
    );
    const prunedPlanes = planes.filter((p) => !removedEdgeIds.has(p.eaveEdgeId));
    setLayoutResult(null);
    applyLevelsUpdate(nextLevels, prunedPlanes, configuredDefaultPitchDeg, targetLvl.id);
    triggerNotice('Courtyard Void removed');
  };

  // Explicit user action: build/rebuild roof planes through single RoofPipeline CPU
  const handleBuildFacesFromClassification = async () => {
    if (isReadOnlyGeometry) return;
    if (!levels.some((l) => l.outline.points.length >= 3)) {
      triggerNotice('Draw or load a roof outline first');
      return;
    }

    pipelineBuildAbortRef.current?.abort();
    const ac = new AbortController();
    pipelineBuildAbortRef.current = ac;

    try {
      const pipelineState = createRoofPipelineState({
        levels,
        planes,
        layout: layoutResult
      });
      const res = await runRoofPipelineBuildAsync({
        state: pipelineState,
        action: 'build_faces',
        defaultPitchDeg: configuredDefaultPitchDeg,
        signal: ac.signal,
        onProgress: (label, pct) => setPipelineBuildStatus({ label, pct })
      });
      if (ac.signal.aborted) return;

      pushUndoSnapshot();
      const rebuiltIdSet = new Set(res.state.planes.map((p) => p.id));
      const nextAssets = assets.filter((a) => rebuiltIdSet.has(a.planeId));
      const nextBreaks = pitchBreaks.filter((pb) => rebuiltIdSet.has(pb.planeId));
      setAssets(nextAssets);
      setPitchBreaks(nextBreaks);
      setIsFacesDirty(false);
      setPresetPickState(null);
      commitRecomputedGeometry({
        levels: res.state.levels,
        planes: res.state.planes,
        assets: nextAssets,
        pitchBreaks: nextBreaks,
        isFacesDirty: false
      });
      if (selectedPlaneId && !rebuiltIdSet.has(selectedPlaneId)) {
        setSelectedPlaneId(null);
      }
      setSelectedPlaneIds((prev) => prev.filter((id) => rebuiltIdSet.has(id)));
      if (startPlaneId && !rebuiltIdSet.has(startPlaneId)) {
        setStartPlaneId(null);
        setSiteOverride(undefined);
      }
      if (res.state.planes.length === 0) {
        triggerNotice('Classify at least 1 edge as Eave to build roof faces');
      } else if (!res.areaSanity.ok && res.areaSanity.warning) {
        triggerNotice(res.areaSanity.warning);
      } else {
        triggerNotice(
          `✓ Built ${res.state.planes.length} roof face${res.state.planes.length === 1 ? '' : 's'} from classification`
        );
      }
    } catch (err) {
      if (!ac.signal.aborted) {
        triggerNotice(err instanceof Error ? err.message : 'Unable to build roof faces');
      }
    } finally {
      if (pipelineBuildAbortRef.current === ac) {
        pipelineBuildAbortRef.current = null;
        setPipelineBuildStatus(null);
      }
    }
  };

  const executeAutoLines = async (targetIds: string[]) => {
    pipelineBuildAbortRef.current?.abort();
    const ac = new AbortController();
    pipelineBuildAbortRef.current = ac;

    try {
      const pipelineState = createRoofPipelineState({
        levels,
        planes,
        layout: layoutResult
      });
      setPendingAutoLinesConfirm(null);
      const res = await runRoofPipelineBuildAsync({
        state: pipelineState,
        action: 'auto_skeleton',
        targetLevelIds: targetIds,
        defaultPitchDeg: configuredDefaultPitchDeg,
        signal: ac.signal,
        onProgress: (label, pct) => setPipelineBuildStatus({ label, pct })
      });
      if (ac.signal.aborted) return;

      pushUndoSnapshot();
      setIsFacesDirty(false);
      setPresetPickState(null);
      commitRecomputedGeometry({
        levels: res.state.levels,
        planes: res.state.planes,
        isFacesDirty: false
      });
      triggerNotice(
        `✓ Generated ${res.generatedLinesCount} roof lines · ${res.state.planes.length} faces`
      );
    } catch (err) {
      if (!ac.signal.aborted) {
        triggerNotice(err instanceof Error ? err.message : 'Unable to solve auto roof lines');
      }
    } finally {
      if (pipelineBuildAbortRef.current === ac) {
        pipelineBuildAbortRef.current = null;
        setPipelineBuildStatus(null);
      }
    }
  };

  // Auto Generate Roof Lines (ONLY on explicit user button click; confirms before replacing existing lines/faces)
  const handleRunAutoLines = () => {
    if (isReadOnlyGeometry) return;
    const targetIds =
      activeLevelId === 'all' && levels.length > 1
        ? levels.filter((l) => l.outline.points.length >= 3).map((l) => l.id)
        : focusedLevel.outline.points.length >= 3
        ? [focusedLevel.id]
        : [];

    if (targetIds.length === 0) {
      triggerNotice('Draw or load a roof outline first');
      return;
    }

    const targetLevels = levels.filter((l) => targetIds.includes(l.id));
    const existingLineCount = targetLevels.reduce((sum, l) => sum + l.skeleton.length, 0);
    const existingPlaneCount = planes.filter((p) =>
      targetIds.includes(p.levelId || 'level-1')
    ).length;
    const hasSuppressed = targetLevels.some(
      (l) => (l.suppressedPlaneEdgeIds?.length || 0) > 0
    );

    if (existingLineCount > 0 || existingPlaneCount > 0 || hasSuppressed) {
      setPendingAutoLinesConfirm({
        targetIds,
        existingLineCount,
        existingPlaneCount
      });
      return;
    }

    executeAutoLines(targetIds);
  };

  // Classify a boundary edge without mutating skeleton or auto-rebuilding faces
  const handleClassifyEdge = (edgeId: string, edgeType: EdgeType) => {
    if (isReadOnlyGeometry) return;
    pushUndoSnapshot();
    const owningLvl = findLevelForEdge(edgeId);
    const nextOutline = classifyOutlineEdge(owningLvl.outline, edgeId, edgeType);
    let nextLevels = levels.map((l) =>
      l.id === owningLvl.id ? { ...l, outline: nextOutline } : l
    );
    if (edgeType === 'outline') {
      nextLevels = unsuppressOutlineEdges(nextLevels, [edgeId]);
    }
    setIsFacesDirty(true);
    commitRecomputedGeometry({
      levels: nextLevels,
      planes,
      isFacesDirty: true,
      skipLayout: true
    });
    triggerNotice(`✓ Classified edge as ${getRoofEdgeTypeMeta(edgeType).label} · Click Build Faces to refresh 3D & cuts`);
  };

  // Batch Multi-Select Edit Handlers (Lock & Install Stage Gated + 15-Step Undo)
  const handleBatchPlanePitch = (planeIds: string[], pitchDeg: number) => {
    if (isReadOnlyGeometry || planeIds.length === 0) return;
    pushUndoSnapshot();
    const pipeRes = updatePlanesBatchViaPipeline(
      createRoofPipelineState({ levels, planes, dirty: { faces: false } }),
      { planeIds, pitchDeg }
    );
    const recomputed = commitRecomputedGeometry({ levels, planes: pipeRes.planes, isFacesDirty });
    const firstConflict =
      recomputed.eaveHeightConflicts[0]?.message || recomputed.pitchConflicts[0]?.message;
    triggerNotice(
      firstConflict
        ? `⚠ Applied ${pitchDeg} ° pitch to ${planeIds.length} faces · ${firstConflict}`
        : `✓ Applied ${pitchDeg} ° pitch to ${planeIds.length} faces`
    );
  };

  const handleBatchPlaneDirection = (planeIds: string[], dir: 'left' | 'right') => {
    if (isReadOnlyGeometry || planeIds.length === 0) return;
    pushUndoSnapshot();
    const pipeRes = updatePlanesBatchViaPipeline(
      createRoofPipelineState({ levels, planes, dirty: { faces: false } }),
      { planeIds, underlapSide: dir }
    );
    commitRecomputedGeometry({ levels, planes: pipeRes.planes, isFacesDirty });
    triggerNotice(`✓ Set lay direction (${dir === 'left' ? 'L→R' : 'R→L'}) on ${planeIds.length} faces`);
  };

  const handleBatchPlaneOrderedSheetLength = (planeIds: string[], lenM: number | undefined) => {
    if (isReadOnlyGeometry || planeIds.length === 0) return;
    pushUndoSnapshot();
    const pipeRes = updatePlanesBatchViaPipeline(
      createRoofPipelineState({ levels, planes, dirty: { faces: false } }),
      { planeIds, orderedSheetLengthM: lenM === undefined ? null : lenM }
    );
    commitRecomputedGeometry({ levels, planes: pipeRes.planes, isFacesDirty });
    triggerNotice(
      lenM !== undefined
        ? `✓ Ordered sheet length set to ${Math.round(lenM * 1000)} mm on ${planeIds.length} faces`
        : `✓ Reset ordered sheet length to modeled run on ${planeIds.length} faces`
    );
  };

  const handleBatchPlaneEaveHeight = (planeIds: string[], heightM: number | null) => {
    if (isReadOnlyGeometry || planeIds.length === 0) return;
    pushUndoSnapshot();
    const clampedZ =
      heightM === null ? null : +Math.max(0.5, Math.min(30, heightM)).toFixed(2);
    const targetPlanesSet = new Set(planeIds);
    const targetEdgeSet = new Set(
      planes.filter((p) => targetPlanesSet.has(p.id) && p.eaveEdgeId).map((p) => p.eaveEdgeId)
    );
    const nextLevels = levels.map((lvl) => {
      const matchedIds = lvl.outline.edges
        .filter((e) => targetEdgeSet.has(e.id))
        .map((e) => e.id);
      return matchedIds.length > 0
        ? { ...lvl, outline: applyEaveHeightToEdges(lvl.outline, matchedIds, clampedZ) }
        : lvl;
    });
    const basePlanes =
      clampedZ === null
        ? planes
        : planes.map((p) => (targetPlanesSet.has(p.id) ? { ...p, eaveHeightM: clampedZ } : p));
    const recomputed = commitRecomputedGeometry({
      levels: nextLevels,
      planes: basePlanes,
      resetUnpinnedToLevelDefault: clampedZ === null,
      isFacesDirty
    });
    triggerNotice(
      clampedZ === null
        ? `✓ Cleared eave pins on ${planeIds.length} faces`
        : recomputed.eaveHeightConflicts.length > 0
        ? `⚠ Pinned Z=${clampedZ} m on ${planeIds.length} faces · ${recomputed.eaveHeightConflicts[0].message}`
        : `✓ Pinned Eave Z = ${clampedZ} m across ${planeIds.length} faces`
    );
  };

  const handleBatchEdgeType = (edgeIds: string[], edgeType: EdgeType) => {
    if (isReadOnlyGeometry || edgeIds.length === 0) return;
    pushUndoSnapshot();
    const targetSet = new Set(edgeIds);
    let nextLevels = levels.map((lvl) => {
      const matched = getAllOutlineEdges(lvl.outline).filter((e) => targetSet.has(e.id)).map((e) => e.id);
      return matched.length > 0
        ? { ...lvl, outline: applyEdgeType(lvl.outline, matched, edgeType) }
        : lvl;
    });
    if (edgeType === 'outline') {
      nextLevels = unsuppressOutlineEdges(nextLevels, edgeIds);
    }
    setIsFacesDirty(true);
    commitRecomputedGeometry({
      levels: nextLevels,
      planes,
      isFacesDirty: true,
      skipLayout: true
    });
    triggerNotice(`✓ Classified ${edgeIds.length} edges as ${getRoofEdgeTypeMeta(edgeType).label} · Click Build Faces to refresh`);
  };

  const handleBatchEdgeWall = (
    edgeIds: string[],
    updates: { hasWall?: boolean; eaveSetbackM?: number }
  ) => {
    if (isReadOnlyGeometry || edgeIds.length === 0) return;
    pushUndoSnapshot();
    const targetSet = new Set(edgeIds);
    const nextLevels = levels.map((lvl) => {
      const matched = getAllOutlineEdges(lvl.outline).filter((e) => targetSet.has(e.id)).map((e) => e.id);
      if (matched.length === 0) return lvl;
      let nextOut = lvl.outline;
      if (updates.eaveSetbackM !== undefined) {
        nextOut = applyEaveSetback(nextOut, matched, updates.eaveSetbackM, updates.hasWall);
      } else {
        matched.forEach((eid) => {
          nextOut = setEdgeWall(nextOut, eid, { hasWall: updates.hasWall });
        });
      }
      return { ...lvl, outline: nextOut };
    });
    commitRecomputedGeometry({
      levels: nextLevels,
      planes,
      isFacesDirty,
      skipLayout: true
    });
    triggerNotice(
      updates.eaveSetbackM !== undefined
        ? `✓ Set ${updates.eaveSetbackM.toFixed(2)} m eave setback on ${edgeIds.length} edges`
        : `✓ Updated wall toggle on ${edgeIds.length} edges`
    );
  };

  const handleBatchEdgeHeight = (edgeIds: string[], heightM: number | null) => {
    if (isReadOnlyGeometry || edgeIds.length === 0) return;
    pushUndoSnapshot();
    const clampedZ =
      heightM === null ? null : +Math.max(0.5, Math.min(30, heightM)).toFixed(2);
    const targetSet = new Set(edgeIds);
    const nextLevels = levels.map((lvl) => {
      const matched = getAllOutlineEdges(lvl.outline).filter((e) => targetSet.has(e.id)).map((e) => e.id);
      return matched.length > 0
        ? { ...lvl, outline: applyEaveHeightToEdges(lvl.outline, matched, clampedZ) }
        : lvl;
    });
    const basePlanes =
      clampedZ === null
        ? planes
        : planes.map((p) => (targetSet.has(p.eaveEdgeId) ? { ...p, eaveHeightM: clampedZ } : p));
    const recomputed = commitRecomputedGeometry({
      levels: nextLevels,
      planes: basePlanes,
      resetUnpinnedToLevelDefault: clampedZ === null,
      isFacesDirty
    });
    triggerNotice(
      clampedZ === null
        ? `✓ Cleared eave pins on ${edgeIds.length} edges`
        : recomputed.eaveHeightConflicts.length > 0
        ? `⚠ Pinned Edge Z=${clampedZ} m on ${edgeIds.length} edges · ${recomputed.eaveHeightConflicts[0].message}`
        : `✓ Pinned Edge Z = ${clampedZ} m across ${edgeIds.length} edges`
    );
  };

  const handleBatchDefineEdges = (
    edgeIds: string[],
    updates: {
      edgeType?: EdgeType;
      pitchDeg?: number;
      eaveHeightM?: number;
      hasWall?: boolean;
      eaveSetbackM?: number;
      underlapSide?: 'left' | 'right';
    }
  ) => {
    if (isReadOnlyGeometry || edgeIds.length === 0) return;
    pushUndoSnapshot();
    const targetSet = new Set(edgeIds);
    let nextLevels = levels.map((lvl) => {
      const matched = getAllOutlineEdges(lvl.outline).filter((e) => targetSet.has(e.id)).map((e) => e.id);
      if (matched.length === 0) return lvl;
      let nextOut = lvl.outline;
      if (updates.edgeType) {
        nextOut = applyEdgeType(nextOut, matched, updates.edgeType);
      }
      if (updates.eaveHeightM !== undefined) {
        nextOut = applyEaveHeightToEdges(nextOut, matched, updates.eaveHeightM);
      }
      if (updates.eaveSetbackM !== undefined) {
        nextOut = applyEaveSetback(nextOut, matched, updates.eaveSetbackM, updates.hasWall);
      } else if (updates.hasWall !== undefined) {
        matched.forEach((eid) => {
          nextOut = setEdgeWall(nextOut, eid, { hasWall: updates.hasWall });
        });
      }
      return { ...lvl, outline: nextOut };
    });

    const pitchDefault = updates.pitchDeg ?? configuredDefaultPitchDeg;
    let pipeState = ensureFaces(
      createRoofPipelineState({
        levels: nextLevels,
        planes,
        dirty: { faces: true }
      }),
      { defaultPitchDeg: pitchDefault, preserveUserDeleted: true }
    ).state;
    const matchedPlaneIds = pipeState.planes
      .filter((p) => targetSet.has(p.eaveEdgeId))
      .map((p) => p.id);
    if (
      matchedPlaneIds.length > 0 &&
      (updates.pitchDeg !== undefined || updates.underlapSide !== undefined)
    ) {
      pipeState = updatePlanesBatchViaPipeline(pipeState, {
        planeIds: matchedPlaneIds,
        pitchDeg: updates.pitchDeg,
        underlapSide: updates.underlapSide
      });
    }
    const syncedLevels = pipeState.levels;
    const syncedPlanes = pipeState.planes;

    commitRecomputedGeometry({
      levels: syncedLevels,
      planes: syncedPlanes,
      isFacesDirty: false
    });
    setIsFacesDirty(false);
    triggerNotice(`✓ Batch updated ${edgeIds.length} edges`);
  };

  const handleBatchSkeletonLineType = (lineIds: string[], lineType: SkeletonLineType) => {
    if (isReadOnlyGeometry || lineIds.length === 0) return;
    pushUndoSnapshot();
    const nextLevels = levels.map((lvl) => ({
      ...lvl,
      skeleton: applySkeletonLineType(lvl.skeleton, lineIds, lineType)
    }));
    applyLevelsUpdate(nextLevels, planes);
    triggerNotice(`✓ Updated ${lineIds.length} roof lines`);
  };

  const handleBatchWallUpdate = (
    facetIds: string[],
    patch: {
      claddingType?: WallCladdingType;
      kind?: WallFacetKind;
      heightM?: number;
      heightSource?: WallHeightSource;
    }
  ) => {
    if (isReadOnlyGeometry || facetIds.length === 0) return;
    pushUndoSnapshot();
    setWallPlan((prev) =>
      prev
        ? batchUpdateWallFacetsInPlan(prev, facetIds, {
            ...patch,
            roofLevels: levels,
            roofPlanes: planes
          })
        : prev
    );
    triggerNotice(`✓ Batch updated ${facetIds.length} wall faces`);
  };

  // ExactRoof Edge Classification, Eave Selection, Sheet Direction & Plane Pitch/Height Setup (Zero Auto-Skeleton)
  const handleSavePlane = (options: {
    edgeType: EdgeType;
    eaveEdgeId: string;
    sheetRunEdgeId: string;
    pitchDeg: number;
    underlapSide: 'left' | 'right';
    eaveHeightM: number;
    eaveLengthM?: number;
    hasWall?: boolean;
    eaveSetbackM?: number;
    name: string;
  }) => {
    if (!selectedEdgeForPlane) return;
    pushUndoSnapshot();
    const owningLvl = findLevelForEdge(selectedEdgeForPlane.id);
    let nextOutline = owningLvl.outline;
    let nextSkel = owningLvl.skeleton;

    const targetEaveId = options.eaveEdgeId || selectedEdgeForPlane.id;
    const targetEaveObjBefore =
      nextOutline.edges.find((e) => e.id === targetEaveId) || selectedEdgeForPlane;
    const currentLen = dist(targetEaveObjBefore.from, targetEaveObjBefore.to);
    if (
      typeof options.eaveLengthM === 'number' &&
      options.eaveLengthM > 0.3 &&
      Math.abs(options.eaveLengthM - currentLen) > 0.01
    ) {
      const prevOut = nextOutline;
      nextOutline = updateEdgeLength(nextOutline, targetEaveId, options.eaveLengthM);
      nextSkel = remapSkeletonForOutlineResize(prevOut, nextOutline, nextSkel);
    }

    // 1. Classify clicked edge as requested without shifting other edges' fall
    nextOutline = classifyOutlineEdge(nextOutline, selectedEdgeForPlane.id, options.edgeType);

    // 2. Ensure the chosen eave edge is marked active ('outline') unless user intentionally clicked it and classified it non-eave while choosing it
    if (targetEaveId !== selectedEdgeForPlane.id || options.edgeType === 'unclassified') {
      nextOutline = classifyOutlineEdge(nextOutline, targetEaveId, 'outline');
    }

    const clampedZ = +Math.max(0.5, Math.min(30, options.eaveHeightM)).toFixed(2);
    const shouldPinZ =
      Boolean(targetEaveObjBefore.eaveHeightPinned) ||
      Math.abs(clampedZ - owningLvl.eaveHeightM) > 0.02;
    nextOutline = {
      ...nextOutline,
      edges: nextOutline.edges.map((e) =>
        e.id === targetEaveId
          ? { ...e, eaveHeightM: clampedZ, ...(shouldPinZ ? { eaveHeightPinned: true } : {}) }
          : e
      )
    };

    if (options.hasWall !== undefined || options.eaveSetbackM !== undefined) {
      nextOutline = setEdgeWall(nextOutline, targetEaveId, {
        hasWall: options.hasWall,
        eaveSetbackM: options.eaveSetbackM
      });
    }

    let nextLevels = levels.map((l) =>
      l.id === owningLvl.id ? { ...l, outline: nextOutline, skeleton: nextSkel } : l
    );
    if (
      targetEaveId !== selectedEdgeForPlane.id ||
      options.edgeType === 'outline' ||
      options.edgeType === 'unclassified'
    ) {
      nextLevels = unsuppressOutlineEdges(nextLevels, [targetEaveId]);
    }

    const updatedEdge =
      nextOutline.edges.find((e) => e.id === targetEaveId) || targetEaveObjBefore;

    if (updatedEdge.type !== 'outline') {
      // User classified this edge as ridge/hip/valley/verge/wall and also targeted it — save classification without forcing a plane
      const prunedPlanes = planes.filter((p) => p.eaveEdgeId !== updatedEdge.id);
      applyLevelsUpdate(nextLevels, prunedPlanes, options.pitchDeg);
      if (selectedPlaneId && !prunedPlanes.some((p) => p.id === selectedPlaneId)) {
        setSelectedPlaneId(null);
      }
      triggerNotice(`✓ Classified edge as ${updatedEdge.type}`);
      return;
    }

    const existingPlane = planes.find((p) => p.eaveEdgeId === targetEaveId);
    const upserted = upsertSinglePlaneViaPipeline({
      levels: nextLevels,
      planes,
      owningLevelId: owningLvl.id,
      eaveEdge: updatedEdge,
      pitchDeg: options.pitchDeg,
      underlapSide: options.underlapSide,
      eaveHeightM: clampedZ,
      sheetRunEdgeId: options.sheetRunEdgeId || targetEaveId,
      orderedSheetLengthM: existingPlane?.orderedSheetLengthM,
      name: options.name,
      existingId: existingPlane?.id,
      matchBy: 'eaveEdgeId'
    });

    const ensured = ensureFaces(
      createRoofPipelineState({
        levels: upserted.state.levels,
        planes: upserted.state.planes,
        dirty: { faces: true }
      }),
      { defaultPitchDeg: options.pitchDeg, preserveUserDeleted: true }
    );
    setIsFacesDirty(false);
    setPresetPickState(null);
    const recomputed = commitRecomputedGeometry({
      levels: ensured.state.levels,
      planes: ensured.state.planes,
      focusLevelId: activeLevelId,
      isFacesDirty: false
    });
    setSelectedPlaneId(upserted.plane.id);
    const firstConflict =
      recomputed.eaveHeightConflicts[0]?.message || recomputed.pitchConflicts[0]?.message;
    triggerNotice(
      firstConflict
        ? `⚠ ${upserted.plane.name} · ${options.pitchDeg} ° @ Z:${clampedZ} m · ${firstConflict}`
        : `✓ ${upserted.plane.name} · ${options.pitchDeg} ° @ Z:${clampedZ} m`
    );
  };

  // Generate Layout Button — computes the plan in the roof worker with a visible loading state.
  const handleGenerateLayoutClick = async () => {
    if (isReadOnlyGeometry) {
      setActiveTab('layout_results');
      return;
    }
    if (!levels.some((l) => l.outline.edges.length >= 3) && planes.length === 0) {
      triggerNotice('Draw outline & set pitch first');
      return;
    }
    try {
      const res = await runLayoutNow({ allowFaceRebuild: planes.length === 0 });
      if (!res || !res.layout) {
        triggerNotice('Draw outline & set pitch first');
        return;
      }
      if (res.levels && res.planes) {
        if (res.planes.length === 0) {
          triggerNotice('Draw outline & set pitch first');
          return;
        }
        setIsFacesDirty(false);
        commitRecomputedGeometry({
          levels: res.levels,
          planes: res.planes,
          isFacesDirty: false
        });
      }
      setActiveTab('layout_results');
      if (!res.areaSanity.ok && res.areaSanity.warning) {
        triggerNotice(res.areaSanity.warning);
      } else {
        triggerNotice(
          `✓ ${res.layout.parents.length} sheets · ${res.layout.totalOrderedMetres.toFixed(1)} m ordered (${res.layout.totalOffcutsReused} offcuts saved ${res.layout.savedMetres} m)`
        );
      }
    } catch (err) {
      triggerNotice(err instanceof Error ? err.message : 'Unable to generate cutting layout');
    }
  };

  // Enumerate all assignable roof lines across all roof levels with accurate 3D sloped lengths
  const assignableLines = useMemo(
    () => getAssignableRoofLinesMultiLevel(levels, planes, assets, pitchBreaks),
    [levels, planes, assets, pitchBreaks]
  );

  const unassignedLineCount = useMemo(
    () =>
      assignableLines.filter((l) => !flashingAssignments.some((a) => a.lineId === l.lineId)).length,
    [assignableLines, flashingAssignments]
  );

  const areaSanity = useMemo(
    () => checkRoofAreaSanity(levels, planes),
    [levels, planes]
  );

  const effectiveRuleSet = useMemo<FlashingRuleSet>(
    () =>
      (measureLocked || lifecycleStage === 'installing') && appliedRulesSnapshot
        ? appliedRulesSnapshot
        : ruleSet,
    [measureLocked, lifecycleStage, appliedRulesSnapshot, ruleSet]
  );

  const flashingRuleContext = useMemo<FlashingRuleContext>(
    () => ({
      windZone: windZoneCode,
      roofProfileFamily,
      ventedRidge,
      colorName: project?.colorName,
      materialName: project?.material,
      outOfScopeLineIds,
      outOfScopeKinds
    }),
    [windZoneCode, roofProfileFamily, ventedRidge, project?.colorName, project?.material, outOfScopeLineIds, outOfScopeKinds]
  );

  const libraryProfiles = useMemo(
    () => getMergedFlashingLibrary(project),
    [project, project?.flashingProfiles, libraryVersion]
  );

  const staleFlashingReport = useMemo(
    () =>
      detectStaleFlashingAssignments(assignableLines, flashingAssignments, {
        flashingContext: flashingRuleContext,
        libraryProfiles,
        ruleSet: effectiveRuleSet,
        previousConflicts: flashingConflicts
      }),
    [
      assignableLines,
      flashingAssignments,
      flashingRuleContext,
      libraryProfiles,
      effectiveRuleSet,
      flashingConflicts
    ]
  );

  const eaveHeightSolution = useMemo(
    () => solveMultiLevelEaveHeightConstraints(levels, planes),
    [levels, planes]
  );

  const pitchConflicts = useMemo<PitchRuleConflict[]>(
    () =>
      companySettings.geometryDefaults.warnStrictE2Pitch
        ? evaluatePlanesPitchCompliance(planes, {
            profileName: project?.profile,
            materialName: project?.material,
            windZone: project?.windZone,
            exposureZone: project?.exposureZone,
            roofProfileFamily
          })
        : [],
    [
      companySettings.geometryDefaults.warnStrictE2Pitch,
      planes,
      project?.profile,
      project?.material,
      project?.windZone,
      project?.exposureZone,
      roofProfileFamily
    ]
  );

  const completenessReport = useMemo(
    () =>
      evaluateTakeoffCompleteness({
        levels,
        planes,
        assignableLines,
        flashingAssignments,
        wallPlan,
        assets,
        areaSanity,
        outOfScopeLineIds,
        outOfScopeKinds,
        flashingConflicts,
        pitchConflicts,
        isFacesDirty
      }),
    [
      levels,
      planes,
      assignableLines,
      flashingAssignments,
      wallPlan,
      assets,
      areaSanity,
      outOfScopeLineIds,
      outOfScopeKinds,
      flashingConflicts,
      pitchConflicts,
      isFacesDirty
    ]
  );

  // Practical vs Optimized comparison runs off the main thread only on screens that show it.
  useEffect(() => {
    const needed =
      activeTab === 'layout_results' || activeTab === 'measure_check' || isOrderModalOpen;
    comparisonSeqRef.current += 1;
    const seq = comparisonSeqRef.current;
    if (!needed || !layoutResult || planes.length === 0 || isFacesDirty) {
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void requestSheetOrderComparison({
        levels,
        planes,
        sheetSpec,
        currentLayout: layoutResult,
        startPlaneId: startPlaneId || undefined,
        siteOverride,
        offcutConfig: roofOffcutConfig,
        offcutProfileKey: offcutProfileKeyForFamily(roofProfileFamily),
        assets,
        pitchBreaks
      })
        .then((summary) => {
          if (cancelled || seq !== comparisonSeqRef.current) return;
          setSheetOrderComparison(summary);
        })
        .catch(() => undefined);
    }, 80);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      comparisonSeqRef.current += 1;
    };
  }, [
    activeTab,
    isOrderModalOpen,
    layoutResult,
    levels,
    planes,
    isFacesDirty,
    sheetSpec,
    startPlaneId,
    siteOverride,
    roofProfileFamily,
    assets,
    pitchBreaks
  ]);

  // Computed BOM & Site Roofing Packs strictly via RoofPipeline. Never block on layout here;
  // the worker updates layoutResult and this cheap BOM rebuild follows.
  const roofBom = useMemo(
    () =>
      ensureBom(
        createRoofPipelineState({
          levels,
          planes,
          layout: layoutResult,
          dirty: {
            faces: false,
            layout: false,
            bom: true
          }
        }),
        {
          sheetSpec,
          sheetOrderMode,
          comparisonSummary: sheetOrderComparison,
          startPlaneId: startPlaneId || undefined,
          siteOverride,
          offcutConfig: roofOffcutConfig,
          offcutProfileKey: offcutProfileKeyForFamily(roofProfileFamily),
          assets,
          pitchBreaks,
          assignments: flashingAssignments,
          assignableLines,
          skipLayout: true
        }
      ).bom,
    [
      planes,
      levels,
      layoutResult,
      sheetSpec,
      startPlaneId,
      siteOverride,
      roofProfileFamily,
      flashingAssignments,
      assignableLines,
      assets,
      pitchBreaks,
      sheetOrderMode,
      sheetOrderComparison
    ]
  );

  const roofingPacks = useMemo(
    () =>
      computeRoofingPacks({
        layout: layoutResult,
        planes,
        customSequencePlaneIds: installProgress.customSequencePlaneIds
      }),
    [layoutResult, planes, installProgress.customSequencePlaneIds]
  );

  const customSequenceMap = useMemo(() => {
    const map = new Map<string, number>();
    roofingPacks.forEach((pk) => map.set(pk.planeId, pk.sequenceNumber));
    return map;
  }, [roofingPacks]);

  const liveOrderPack = useMemo(() => {
    if (measureLocked && frozenOrderPack) return frozenOrderPack;
    return buildOrderPackViaPipeline({
      project,
      planes,
      levels,
      layout: layoutResult,
      bom: roofBom,
      assignableLines,
      assignments: flashingAssignments,
      libraryProfiles,
      assets,
      wallPlan,
      completenessReport,
      locked: measureLocked,
      confirmedAt: project?.roofPlanModel?.measureConfirmedAt,
      confirmedBy: project?.roofPlanModel?.measureConfirmedBy,
      sheetOrderMode,
      comparisonSummary: sheetOrderComparison,
      roofProfileFamily,
      ventedRidge,
      ruleSetVersion: ruleSetVersion ?? effectiveRuleSet.version,
      ruleSetCapturedAt,
      ruleSetRevision
    });
  }, [
    measureLocked,
    frozenOrderPack,
    project,
    planes,
    levels,
    layoutResult,
    roofBom,
    assignableLines,
    flashingAssignments,
    libraryProfiles,
    assets,
    wallPlan,
    completenessReport,
    sheetOrderMode,
    sheetOrderComparison,
    roofProfileFamily,
    ventedRidge,
    ruleSetVersion,
    effectiveRuleSet.version,
    ruleSetCapturedAt,
    ruleSetRevision
  ]);

  // Deterministic audit simulates every start-face layout, so run it in the worker and
  // only while the Measure check screen is visible.
  useEffect(() => {
    auditSeqRef.current += 1;
    const seq = auditSeqRef.current;
    if (
      activeTab !== 'measure_check' ||
      planes.length === 0 ||
      isFacesDirty ||
      !layoutResult
    ) {
      setAuditComputing(false);
      setDeterministicAuditReport(undefined);
      return;
    }
    let cancelled = false;
    setAuditComputing(true);
    const timer = window.setTimeout(() => {
      void requestDeterministicRoofAudit({
        planes,
        levels,
        layout: layoutResult,
        sheetSpec,
        assignableLines,
        flashingAssignments,
        assets,
        pitchBreaks,
        profileName: project?.profile || 'TRS Corrugate 0.55mm',
        windZone: project?.windZone || 'High',
        prevailingWind: 'SW',
        offcutConfig: roofOffcutConfig,
        offcutProfileKey: offcutProfileKeyForFamily(roofProfileFamily),
        siteOverride
      })
        .then((report) => {
          if (cancelled || seq !== auditSeqRef.current) return;
          setDeterministicAuditReport(report);
          setAuditComputing(false);
        })
        .catch(() => {
          if (cancelled || seq !== auditSeqRef.current) return;
          setAuditComputing(false);
        });
    }, 120);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      auditSeqRef.current += 1;
    };
  }, [
    activeTab,
    planes,
    levels,
    layoutResult,
    sheetSpec,
    assignableLines,
    flashingAssignments,
    assets,
    pitchBreaks,
    isFacesDirty,
    project?.profile,
    project?.windZone,
    roofProfileFamily,
    siteOverride
  ]);

  const isReadOnlyGeometry =
    lifecycleStage === 'installing' || (lifecycleStage === 'measuring' && measureLocked);

  const activeMeasuredEnvelope = useMemo<EnvelopeSnapshot | null>(() => {
    if (!measureLocked) return null;
    if (envelopeSnapshot?.kind === 'measured') return envelopeSnapshot;
    return getLatestMeasuredEnvelope({ envelopeSnapshot, envelopeHistory });
  }, [measureLocked, envelopeSnapshot, envelopeHistory]);

  const installGateBlocked = lifecycleStage === 'installing' && !activeMeasuredEnvelope;
  const isUsingFrozenMeasured =
    (lifecycleStage === 'installing' || measureLocked) && Boolean(activeMeasuredEnvelope);

  const installLevels = useMemo(
    () =>
      isUsingFrozenMeasured && activeMeasuredEnvelope
        ? activeMeasuredEnvelope.model.levels || levels
        : levels,
    [isUsingFrozenMeasured, activeMeasuredEnvelope, levels]
  );
  const installPlanes = useMemo(
    () =>
      isUsingFrozenMeasured && activeMeasuredEnvelope
        ? activeMeasuredEnvelope.model.planes || planes
        : planes,
    [isUsingFrozenMeasured, activeMeasuredEnvelope, planes]
  );
  const installLayout = useMemo(
    () =>
      isUsingFrozenMeasured && activeMeasuredEnvelope
        ? activeMeasuredEnvelope.model.layout || null
        : layoutResult,
    [isUsingFrozenMeasured, activeMeasuredEnvelope, layoutResult]
  );
  const installBom = useMemo(
    () =>
      isUsingFrozenMeasured && activeMeasuredEnvelope ? activeMeasuredEnvelope.bom : roofBom,
    [isUsingFrozenMeasured, activeMeasuredEnvelope, roofBom]
  );
  const installOrderPack = useMemo(
    () =>
      isUsingFrozenMeasured && activeMeasuredEnvelope
        ? activeMeasuredEnvelope.orderPack
        : liveOrderPack,
    [isUsingFrozenMeasured, activeMeasuredEnvelope, liveOrderPack]
  );
  const installAssignments = useMemo(
    () =>
      isUsingFrozenMeasured && activeMeasuredEnvelope
        ? activeMeasuredEnvelope.model.flashingAssignments || []
        : flashingAssignments,
    [isUsingFrozenMeasured, activeMeasuredEnvelope, flashingAssignments]
  );
  const installAssets = useMemo(
    () =>
      isUsingFrozenMeasured && activeMeasuredEnvelope
        ? activeMeasuredEnvelope.model.assets || []
        : assets,
    [isUsingFrozenMeasured, activeMeasuredEnvelope, assets]
  );
  const installWallPlan = useMemo(
    () =>
      isUsingFrozenMeasured && activeMeasuredEnvelope
        ? activeMeasuredEnvelope.model.wallPlan ?? null
        : wallPlan,
    [isUsingFrozenMeasured, activeMeasuredEnvelope, wallPlan]
  );
  const installAssignableLines = useMemo(
    () =>
      isUsingFrozenMeasured && activeMeasuredEnvelope
        ? getAssignableRoofLinesMultiLevel(
            installLevels,
            installPlanes,
            installAssets,
            activeMeasuredEnvelope.model.pitchBreaks || []
          )
        : assignableLines,
    [
      isUsingFrozenMeasured,
      activeMeasuredEnvelope,
      installLevels,
      installPlanes,
      installAssets,
      assignableLines
    ]
  );
  const installPacks = useMemo(() => {
    if (installGateBlocked) return [];
    return computeRoofingPacks({
      layout: installLayout,
      planes: installPlanes,
      customSequencePlaneIds: installProgress.customSequencePlaneIds
    });
  }, [installGateBlocked, installLayout, installPlanes, installProgress.customSequencePlaneIds]);

  const pushUndoSnapshot = () => {
    if (isReadOnlyGeometry) return;
    const snap: RoofUndoSnapshot = {
      levels: levels.map((l) => ({
        ...l,
        outline: { ...l.outline, edges: [...l.outline.edges], points: [...l.outline.points] },
        skeleton: [...l.skeleton]
      })),
      activeLevelId,
      outline: { ...outline, edges: [...outline.edges], points: [...outline.points] },
      skeleton: [...skeleton],
      planes: [...planes],
      wallPlan: wallPlan ? { ...wallPlan, facets: [...wallPlan.facets] } : null,
      flashingAssignments: [...flashingAssignments],
      flashingConflicts: [...flashingConflicts]
    };
    undoStackRef.current = [...undoStackRef.current.slice(-14), snap];
    setCanUndo(true);
  };

  const handleUndo = () => {
    if (isReadOnlyGeometry || undoStackRef.current.length === 0) return;
    const prevSnap = undoStackRef.current[undoStackRef.current.length - 1];
    undoStackRef.current = undoStackRef.current.slice(0, -1);
    setCanUndo(undoStackRef.current.length > 0);
    setActiveLevelId(prevSnap.activeLevelId);
    setIsFacesDirty(false);
    commitRecomputedGeometry({
      levels: prevSnap.levels,
      planes: prevSnap.planes,
      focusLevelId: prevSnap.activeLevelId,
      wallPlan: prevSnap.wallPlan,
      flashingAssignments: prevSnap.flashingAssignments,
      previousFlashingConflicts: prevSnap.flashingConflicts,
      isFacesDirty: false
    });
    triggerNotice('✓ Undid last change');
  };

  const undoActionRef = useRef({ handleUndo, isReadOnlyGeometry });
  undoActionRef.current = { handleUndo, isReadOnlyGeometry };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!isHostActiveRef.current || undoActionRef.current.isReadOnlyGeometry) return;
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
        const tag = (e.target as HTMLElement | null)?.tagName;
        const isEditable =
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          Boolean((e.target as HTMLElement | null)?.isContentEditable);
        if (isEditable) return;
        if (undoStackRef.current.length > 0) {
          e.preventDefault();
          undoActionRef.current.handleUndo();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleChangeSheetOrderMode = (nextMode: SheetOrderMode) => {
    if (measureLocked || lifecycleStage === 'installing') return;
    setSheetOrderMode(nextMode);
    triggerNotice(
      nextMode === 'practical'
        ? 'Sheet Ordering: Practical (Simple Site Cut List)'
        : 'Sheet Ordering: Optimized (Tight Repress Nest)'
    );
  };

  const buildCurrentSnapshot = (overrides?: Partial<ExactRoofModelSnapshot>): ExactRoofModelSnapshot => ({
    version: 2,
    stage: overrides?.stage ?? lifecycleStage,
    measureLocked: overrides?.measureLocked ?? measureLocked,
    measureConfirmedAt: overrides?.measureConfirmedAt ?? project?.roofPlanModel?.measureConfirmedAt,
    measureConfirmedBy: overrides?.measureConfirmedBy ?? project?.roofPlanModel?.measureConfirmedBy,
    sheetOrderMode: overrides?.sheetOrderMode ?? sheetOrderMode,
    selectedPreset,
    outline,
    skeleton,
    planes,
    levels,
    activeLevelId,
    startPlaneId,
    siteOverride,
    assets,
    pitchBreaks,
    flashingAssignments,
    flashingConflicts,
    eaveHeightConflicts: eaveHeightSolution.conflicts,
    pitchConflicts,
    ventedRidge,
    windZoneCode,
    roofProfileFamily,
    ruleSetVersion: overrides?.ruleSetVersion ?? ruleSetVersion ?? effectiveRuleSet.version,
    ruleSetCapturedAt: overrides?.ruleSetCapturedAt ?? ruleSetCapturedAt,
    ruleSetRevision: overrides?.ruleSetRevision ?? ruleSetRevision,
    appliedRulesSnapshot:
      overrides?.appliedRulesSnapshot !== undefined
        ? overrides.appliedRulesSnapshot
        : appliedRulesSnapshot || effectiveRuleSet,
    outOfScopeLineIds,
    outOfScopeKinds,
    installProgress: overrides?.installProgress ?? installProgress,
    planUnderlay: overrides?.planUnderlay !== undefined ? overrides.planUnderlay : planUnderlay,
    wallPlan: overrides?.wallPlan !== undefined ? overrides.wallPlan : wallPlan,
    layout: overrides?.layout !== undefined ? overrides.layout : layoutResult || undefined,
    bom: overrides?.bom ?? roofBom,
    orderPack:
      overrides?.orderPack !== undefined
        ? overrides.orderPack
        : measureLocked
        ? frozenOrderPack || liveOrderPack
        : undefined,
    envelopeSnapshot:
      overrides?.envelopeSnapshot !== undefined ? overrides.envelopeSnapshot : envelopeSnapshot,
    envelopeHistory:
      overrides?.envelopeHistory !== undefined ? overrides.envelopeHistory : envelopeHistory,
    lastUpdatedAt: new Date().toISOString(),
    updatedBy: activeMemberName || 'ApexMap User'
  });

  const handleAssignStandardFlashings = (
    overrideRuleSet?: FlashingRuleSet,
    overrideContext?: Partial<FlashingRuleContext>
  ) => {
    if (isReadOnlyGeometry) return;
    if (assignableLines.length === 0) {
      triggerNotice('Build roof faces first to enumerate ridge, hip, valley, barge, and apron runs');
      return;
    }
    const activeRules = overrideRuleSet || effectiveRuleSet;
    const ctx: FlashingRuleContext = { ...flashingRuleContext, ...(overrideContext || {}) };
    const res = assignStandardFlashings(
      assignableLines,
      ctx,
      libraryProfiles,
      activeRules,
      flashingAssignments
    );
    const nowIso = new Date().toISOString();
    commitRecomputedGeometry({
      levels,
      planes,
      flashingAssignments: res.assignments,
      previousFlashingConflicts: [],
      isFacesDirty
    });
    setAppliedRulesSnapshot(res.ruleSet);
    setRuleSetVersion(res.ruleSet.version);
    setRuleSetCapturedAt(nowIso);
    setRuleSetRevision(nowIso);
    const ruleCount = res.assignments.filter((a) => a.source === 'rule').length;
    const manualCount = res.assignments.filter((a) => a.source === 'user').length;
    triggerNotice(
      `✓ Assigned ${ruleCount} rule flashing${ruleCount === 1 ? '' : 's'}${
        manualCount > 0 ? ` · ${manualCount} manual kept` : ''
      }${res.unresolvedLineIds.length > 0 ? ` · ${res.unresolvedLineIds.length} unmatched` : ''}`
    );
  };

  const handleSyncStaleFlashings = () => {
    if (isReadOnlyGeometry || !staleFlashingReport.hasChanges) return;
    const recomputed = commitRecomputedGeometry({
      levels,
      planes,
      flashingAssignments: staleFlashingReport.syncedAssignments,
      previousFlashingConflicts: staleFlashingReport.flashingConflicts,
      isFacesDirty,
      skipLayout: true
    });
    const updatedCount =
      staleFlashingReport.staleItems.length +
      staleFlashingReport.orphanAssignments.length +
      recomputed.flashingConflicts.length;
    triggerNotice(`✓ Synced ${updatedCount} changed roof flashing edge${updatedCount === 1 ? '' : 's'}`);
  };

  const handleRunTakeoffPlaybook = async () => {
    if (isReadOnlyGeometry || isTakeoffRunning) return;
    if (!levels.some((l) => l.outline.points.length >= 3)) {
      triggerNotice('Draw or load a roof outline first');
      return;
    }
    setIsTakeoffRunning(true);
    setPipelineBuildStatus({ label: 'Running roof takeoff…', pct: 45 });
    await new Promise<void>((resolve) => window.setTimeout(resolve, 30));
    try {
      const pipeState = createRoofPipelineState({
        levels,
        planes,
        layout: layoutResult
      });
      const res = runTakeoffPlaybook(pipeState, {
        sheetSpec,
        sheetOrderMode,
        defaultPitchDeg: configuredDefaultPitchDeg,
        preserveUserDeleted: true,
        startPlaneId: startPlaneId || undefined,
        siteOverride,
        offcutConfig: roofOffcutConfig,
        offcutProfileKey: offcutProfileKeyForFamily(roofProfileFamily),
        assets,
        pitchBreaks,
        wallPlan,
        project,
        flashingContext: flashingRuleContext,
        libraryProfiles,
        ruleSet: effectiveRuleSet,
        existingAssignments: flashingAssignments,
        locked: measureLocked
      });

      if (!res.ok) {
        setIsFacesDirty(true);
        commitRecomputedGeometry({
          levels: res.state.levels,
          planes: res.state.planes,
          isFacesDirty: true,
          skipLayout: true
        });
        triggerNotice(
          `Stage (${res.stage}): ${res.areaSanity.warning || 'Area sanity check failed — takeoff aborted'}`
        );
        return;
      }

      pushUndoSnapshot();
      setIsFacesDirty(false);
      setPresetPickState(null);
      const recomputed = commitRecomputedGeometry({
        levels: res.state.levels,
        planes: res.state.planes,
        flashingAssignments: res.assignments,
        previousFlashingConflicts: flashingConflicts,
        isFacesDirty: false
      });
      if (res.ruleSnapshot) {
        setAppliedRulesSnapshot(res.ruleSnapshot.appliedRulesSnapshot);
        setRuleSetVersion(res.ruleSnapshot.ruleSetVersion);
        setRuleSetCapturedAt(res.ruleSnapshot.ruleSetCapturedAt);
        setRuleSetRevision(res.ruleSnapshot.ruleSetRevision);
      }
      const truthfulAreaM2 = computeTruthfulRoofAreaM2(recomputed.planes);
      const flashingSticksCount = recomputed.flashingAssignments.reduce(
        (sum, a) => sum + (a.quantity || 0),
        0
      );
      triggerNotice(
        `✓ Takeoff complete: ${recomputed.planes.length} faces · ${truthfulAreaM2.toFixed(1)} m² · ${(
          res.layout?.totalOrderedMetres || 0
        ).toFixed(1)} m sheets · ${flashingSticksCount} flashing sticks`
      );
    } catch (err) {
      triggerNotice(err instanceof Error ? err.message : 'Unable to run takeoff playbook');
    } finally {
      setIsTakeoffRunning(false);
      setPipelineBuildStatus(null);
    }
  };

  const projectPlans = useMemo(() => {
    const combined = [
      ...(project?.architecturalPlans || []),
      ...(project?.plans || [])
    ];
    const seen = new Set<string>();
    return combined.filter((p) => {
      if (seen.has(p.id)) return false;
      seen.add(p.id);
      return true;
    });
  }, [project?.architecturalPlans, project?.plans]);

  const persistSnapshotToProject = (snap: ExactRoofModelSnapshot) => {
    lastEmittedModelUpdatedAtRef.current = snap.lastUpdatedAt;
    const activePlanes = snap.planes || planes;
    const activeLayout = snap.layout ?? layoutResult;
    const activeAssignments = snap.flashingAssignments || flashingAssignments;
    if (onSaveToProject && activeLayout) {
      onSaveToProject(activePlanes, activeLayout, activeAssignments, snap);
      return;
    }
    if (project && onUpdateProject) {
      const convertedFacets = convertExactLayoutToRoofFacets({
        planes: activePlanes,
        layout: activeLayout || null,
        colorName: project.colorName
      });
      const resolvedArea =
        snap.envelopeSnapshot?.areaM2 ??
        snap.bom?.totalRoofAreaM2 ??
        roofBom.totalRoofAreaM2 ??
        project.roofAreaM2;
      onUpdateProject({
        ...project,
        roofAreaM2: +(resolvedArea || project.roofAreaM2).toFixed(1),
        roofPlanModel: {
          ...(project.roofPlanModel || {}),
          ...snap,
          facets: convertedFacets,
          pitchDegrees: activePlanes[0]?.pitchDeg || project.roofPitchDegrees
        },
        roofMapFacets: convertedFacets
      });
    }
  };

  const handleSaveToProject = async () => {
    if (isSaving) return;
    setIsSaving(true);
    try {
      const freshLayout = await ensureFreshLayout();
      const layoutForSave = freshLayout ?? layoutResultRef.current;
      if (planes.length > 0 && !layoutForSave) {
        triggerNotice('Sheet plan is still building — try saving again in a moment');
        return;
      }
      const freshBom = ensureBom(
        createRoofPipelineState({
          levels,
          planes,
          layout: layoutForSave,
          dirty: { faces: false, layout: false, bom: true }
        }),
        {
          sheetSpec,
          sheetOrderMode,
          comparisonSummary: sheetOrderComparison,
          startPlaneId: startPlaneId || undefined,
          siteOverride,
          offcutConfig: roofOffcutConfig,
          offcutProfileKey: offcutProfileKeyForFamily(roofProfileFamily),
          assets,
          pitchBreaks,
          assignments: flashingAssignments,
          assignableLines,
          skipLayout: true
        }
      ).bom;
      const snap = buildCurrentSnapshot({
        layout: layoutForSave || undefined,
        bom: freshBom
      });
      persistSnapshotToProject(snap);
      if (project?.id) {
        void logProjectEvent({
          projectId: project.id,
          actorId: supabaseUser?.id || profile?.id,
          actorName: profile?.full_name || activeMemberName,
          type: 'model_saved',
          title: `ExactRoofing model saved (${lifecycleStage})`,
          details: {
            lifecycle_stage: lifecycleStage,
            roof_area_m2: snap.bom?.totalRoofAreaM2 ?? roofBom.totalRoofAreaM2,
            plane_count: snap.planes?.length || planes.length
          }
        });
      }
      triggerNotice(
        project ? `✓ Saved stage (${lifecycleStage}) & BOM to ${project.projectNumber}` : '✓ Saved roof plan'
      );
    } catch (err) {
      triggerNotice(err instanceof Error ? err.message : 'Unable to save roof plan');
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmLockMeasure = async () => {
    if (!completenessReport.canLockMeasure || !areaSanity.ok) {
      setIsMeasureLockGateOpen(true);
      triggerNotice(
        !areaSanity.ok && areaSanity.warning
          ? areaSanity.warning
          : `Resolve ${completenessReport.blockersCount} blocker(s) before locking measure`
      );
      return;
    }
    const confirmedAt = new Date().toISOString();
    const confirmedBy = activeMemberName || 'Site Lead';
    setPipelineBuildStatus({ label: 'Locking measure & building order pack…', pct: 65 });
    await new Promise<void>((resolve) => window.setTimeout(resolve, 30));
    let stillDataUrl: string | null = null;
    try {
      const stillRes = await captureRoofStillDataUrl({ maxEdgePx: 1600, timeoutMs: 800 });
      stillDataUrl = stillRes.dataUrl;
    } catch {
      stillDataUrl = null;
    }
    let lockLayout: LayoutResult | null = null;
    try {
      lockLayout = await ensureFreshLayout();
      if (planes.length > 0 && !lockLayout) {
        triggerNotice('Sheet plan is still building — try locking again in a moment');
        return;
      }
      let lockComparison = sheetOrderComparison;
      if (!lockComparison && lockLayout) {
        try {
          lockComparison = await requestSheetOrderComparison({
            levels,
            planes,
            sheetSpec,
            currentLayout: lockLayout,
            startPlaneId: startPlaneId || undefined,
            siteOverride,
            offcutConfig: roofOffcutConfig,
            offcutProfileKey: offcutProfileKeyForFamily(roofProfileFamily),
            assets,
            pitchBreaks
          });
        } catch {
          lockComparison = undefined;
        }
      }
      const pipeRes = ensureBom(
        createRoofPipelineState({
          levels,
          planes,
          layout: lockLayout ?? layoutResult,
          dirty: {
            faces: false,
            layout: false,
            bom: true
          }
        }),
        {
          sheetSpec,
          sheetOrderMode,
          comparisonSummary: lockComparison,
          startPlaneId: startPlaneId || undefined,
          siteOverride,
          offcutConfig: roofOffcutConfig,
          offcutProfileKey: offcutProfileKeyForFamily(roofProfileFamily),
          assets,
          pitchBreaks,
          assignments: flashingAssignments,
          assignableLines,
          skipLayout: true,
          strictDirtyCheck: true,
          strictAreaSanity: true,
          project,
          libraryProfiles,
          wallPlan,
          completenessReport,
          locked: true,
          confirmedAt,
          confirmedBy,
          roofProfileFamily,
          ventedRidge,
          ruleSetVersion: ruleSetVersion ?? effectiveRuleSet.version,
          ruleSetCapturedAt: ruleSetCapturedAt || confirmedAt,
          ruleSetRevision: ruleSetRevision || ruleSetCapturedAt || confirmedAt
        }
      );
      if (pipeRes.state.layout && !layoutResult) {
        setLayoutResult(pipeRes.state.layout);
        layoutResultRef.current = pipeRes.state.layout;
      }
      const emittedOrderPack = pipeRes.orderPack!;
      const frozenRulesSnap = appliedRulesSnapshot || effectiveRuleSet;
      const frozenRuleVer = ruleSetVersion ?? frozenRulesSnap.version;
      const frozenRuleCaptured = ruleSetCapturedAt || confirmedAt;
      const frozenRuleRevision = ruleSetRevision || frozenRuleCaptured;
      const baseLockedModel = buildCurrentSnapshot({
        stage: 'installing',
        measureLocked: true,
        measureConfirmedAt: confirmedAt,
        measureConfirmedBy: confirmedBy,
        layout: pipeRes.state.layout || layoutResult || undefined,
        bom: pipeRes.bom,
        orderPack: emittedOrderPack,
        appliedRulesSnapshot: frozenRulesSnap,
        ruleSetVersion: frozenRuleVer,
        ruleSetCapturedAt: frozenRuleCaptured,
        ruleSetRevision: frozenRuleRevision
      });
      const measuredEnvelope = buildEnvelopeSnapshot({
        revision: getNextEnvelopeRevision(envelopeSnapshot, envelopeHistory),
        kind: 'measured',
        model: baseLockedModel,
        bom: pipeRes.bom,
        orderPack: emittedOrderPack,
        areaSanity,
        completenessReport,
        stillDataUrl,
        createdAt: confirmedAt
      });
      const nextHistory = appendMeasuredEnvelopeHistory(envelopeHistory, measuredEnvelope, 5);
      const nextSnap = buildCurrentSnapshot({
        stage: 'installing',
        measureLocked: true,
        measureConfirmedAt: confirmedAt,
        measureConfirmedBy: confirmedBy,
        layout: pipeRes.state.layout || layoutResult || undefined,
        bom: pipeRes.bom,
        orderPack: emittedOrderPack,
        appliedRulesSnapshot: frozenRulesSnap,
        ruleSetVersion: frozenRuleVer,
        ruleSetCapturedAt: frozenRuleCaptured,
        ruleSetRevision: frozenRuleRevision,
        envelopeSnapshot: measuredEnvelope,
        envelopeHistory: nextHistory
      });
      setEnvelopeSnapshot(measuredEnvelope);
      setEnvelopeHistory(nextHistory);
      setAppliedRulesSnapshot(frozenRulesSnap);
      setRuleSetVersion(frozenRuleVer);
      setRuleSetCapturedAt(frozenRuleCaptured);
      setRuleSetRevision(frozenRuleRevision);
      setFrozenOrderPack(emittedOrderPack);
      setIsMeasureLockGateOpen(false);
      setMeasureLocked(true);
      setLifecycleStage('installing');
      setActiveTab('layout_results');
      setIsToolsDockOpen(false);
      setIsInspectorOpen(false);
      persistSnapshotToProject(nextSnap);
      triggerNotice(
        `Measure confirmed & locked (Rev ${measuredEnvelope.revision}) · Order Pack emitted for site & yard`
      );
    } catch (err) {
      setIsMeasureLockGateOpen(true);
      triggerNotice(err instanceof Error ? err.message : 'Unable to lock measure');
    } finally {
      setPipelineBuildStatus(null);
    }
  };

  const handleRequestLockMeasure = () => {
    if (!completenessReport.canLockMeasure || !areaSanity.ok || completenessReport.warningsCount > 0) {
      setIsMeasureLockGateOpen(true);
      return;
    }
    void handleConfirmLockMeasure();
  };

  const handleJumpToCompletenessIssue = (issue: TakeoffCompletenessIssue) => {
    setIsMeasureLockGateOpen(false);
    if (issue.category === 'area_sanity') {
      setActiveTab('canvas_plan');
      setIsToolsDockOpen(true);
      return;
    }
    if (issue.category === 'undetailed_return') {
      setWallFilterMode('returns');
      if (issue.targetId) {
        handleOpenWallElevation(issue.targetId);
      } else {
        setActiveTab('wall_plan');
      }
      return;
    }
    if (issue.category === 'undetailed_parapet') {
      setWallFilterMode('parapets');
      if (issue.targetId) {
        handleOpenWallElevation(issue.targetId);
      } else {
        setActiveTab('wall_plan');
      }
      return;
    }
    if (issue.category === 'undetailed_secondary') {
      setWallFilterMode('secondary');
      if (issue.targetId) {
        handleOpenWallElevation(issue.targetId);
      } else {
        setActiveTab('wall_plan');
      }
      return;
    }
    if (issue.category === 'opening_overlap') {
      setWallFilterMode('all');
      if (issue.targetId) {
        handleOpenWallElevation(issue.targetId);
      } else {
        setActiveTab('wall_plan');
      }
      return;
    }
    if (issue.category === 'undetailed_wall') {
      setWallFilterMode('undetailed');
      if (issue.targetId) {
        handleOpenWallElevation(issue.targetId);
      } else {
        setActiveTab('wall_plan');
      }
      return;
    }
    if (issue.category === 'missing_flashing') {
      if (issue.targetId) {
        setActiveFlashingLineId(issue.targetId);
      }
      return;
    }
    if (issue.category === 'flashing_conflict') {
      if (issue.targetId && assignableLines.some((l) => l.lineId === issue.targetId)) {
        setActiveFlashingLineId(issue.targetId);
      } else {
        setActiveTab('canvas_plan');
        setIsInspectorOpen(true);
      }
      return;
    }
    if (issue.category === 'pitch_rule_conflict') {
      setActiveTab('canvas_plan');
      if (issue.targetId) {
        handleSelectPlane(issue.targetId);
      }
      setIsInspectorOpen(true);
      return;
    }
    if (issue.category === 'incomplete_plane') {
      setActiveTab('canvas_plan');
      if (issue.targetId) {
        const matchedPlane = planes.find((p) => p.id === issue.targetId);
        if (matchedPlane) {
          handleSelectPlane(matchedPlane.id);
        } else {
          handleSelectLevel(issue.targetId);
        }
      }
      setIsInspectorOpen(true);
      return;
    }
    if (issue.category === 'mixed_pitch') {
      setActiveTab('canvas_plan');
      const targetLvlId = issue.targetId || activeLevelId;
      if (targetLvlId && targetLvlId !== 'all') {
        handleSelectLevel(targetLvlId);
      }
      const lvlPlanes = planes
        .filter((p) => !p.isVirtualAssetPlane && (targetLvlId === 'all' || (p.levelId || 'level-1') === targetLvlId))
        .map((p) => p.id);
      if (lvlPlanes.length > 0) {
        setSelectedPlaneIds(lvlPlanes);
      }
      setIsInspectorOpen(true);
      return;
    }
    if (issue.category === 'incomplete_penetration') {
      setActiveTab('canvas_plan');
      if (issue.targetId) {
        handleSelectAsset(issue.targetId);
      }
      setIsInspectorOpen(true);
    }
  };

  const handleUnlockMeasure = () => {
    const nextRev = getNextEnvelopeRevision(envelopeSnapshot, envelopeHistory);
    const unlockedOrderPack = buildOrderPackViaPipeline({
      project,
      planes,
      levels,
      layout: layoutResult,
      bom: roofBom,
      assignableLines,
      assignments: flashingAssignments,
      libraryProfiles,
      assets,
      wallPlan,
      completenessReport,
      locked: false,
      sheetOrderMode,
      comparisonSummary: sheetOrderComparison,
      roofProfileFamily,
      ventedRidge,
      ruleSetVersion: ruleSetVersion ?? effectiveRuleSet.version,
      ruleSetCapturedAt,
      ruleSetRevision
    });
    const baseUnlockedSnap = buildCurrentSnapshot({
      stage: 'measuring',
      measureLocked: false,
      orderPack: null,
      envelopeHistory
    });
    let nextEstimatedEnvelope: EnvelopeSnapshot | null = null;
    try {
      nextEstimatedEnvelope = buildEnvelopeSnapshot({
        revision: nextRev,
        kind: 'estimated',
        model: baseUnlockedSnap,
        bom: roofBom,
        orderPack: unlockedOrderPack,
        areaSanity,
        completenessReport,
        stillDataUrl: envelopeSnapshot?.stillDataUrl ?? null
      });
    } catch {
      nextEstimatedEnvelope = null;
    }
    const nextSnap = buildCurrentSnapshot({
      stage: 'measuring',
      measureLocked: false,
      orderPack: null,
      envelopeSnapshot: nextEstimatedEnvelope,
      envelopeHistory
    });
    setEnvelopeSnapshot(nextEstimatedEnvelope);
    setFrozenOrderPack(null);
    setMeasureLocked(false);
    setLifecycleStage('measuring');
    setActiveTab('measure_check');
    setIsMeasureExpanded(false);
    if (!isMobile) {
      setIsToolsDockOpen(true);
      setIsInspectorOpen(true);
    }
    persistSnapshotToProject(nextSnap);
    triggerNotice('Measure unlocked for variations & re-measure · Prior measured history kept');
  };

  const handlePushOrderModalToQuote = (opts: {
    targetQuoteId: string | 'new';
    profile: RoofingProfile;
    material: CoilMaterial;
    colorName: string;
    markupPercent: number;
    includeHardware: boolean;
    includeUnderlay: boolean;
    includeLabourEstimate: boolean;
    replaceExistingSections: boolean;
    stillDataUrl?: string | null;
    stillCaptureFailed?: boolean;
  }) => {
    if (!onPushBomToQuote) return;
    let emittedEnvelope: EnvelopeSnapshot;
    let nextHistory = envelopeHistory;

    if (measureLocked && activeMeasuredEnvelope) {
      emittedEnvelope = {
        ...activeMeasuredEnvelope,
        stillDataUrl:
          opts.stillDataUrl !== undefined
            ? opts.stillDataUrl
            : activeMeasuredEnvelope.stillDataUrl ?? null
      };
      nextHistory = appendMeasuredEnvelopeHistory(envelopeHistory, emittedEnvelope, 5);
    } else {
      const pushBom = isUsingFrozenMeasured ? installBom : roofBom;
      const pushOrderPack = isUsingFrozenMeasured ? installOrderPack : liveOrderPack;
      const revision =
        envelopeSnapshot?.kind === 'estimated'
          ? envelopeSnapshot.revision
          : getNextEnvelopeRevision(envelopeSnapshot, envelopeHistory);
      const baseModel = buildCurrentSnapshot({
        bom: pushBom,
        orderPack: pushOrderPack,
        envelopeHistory
      });
      emittedEnvelope = buildEnvelopeSnapshot({
        revision,
        kind: 'estimated',
        model: baseModel,
        bom: pushBom,
        orderPack: pushOrderPack,
        areaSanity,
        completenessReport,
        stillDataUrl: opts.stillDataUrl ?? envelopeSnapshot?.stillDataUrl ?? null
      });
    }

    const persistedSnap = buildCurrentSnapshot({
      bom: emittedEnvelope.bom,
      orderPack: emittedEnvelope.kind === 'measured' ? emittedEnvelope.orderPack : undefined,
      envelopeSnapshot: emittedEnvelope,
      envelopeHistory: nextHistory
    });
    setEnvelopeSnapshot(emittedEnvelope);
    setEnvelopeHistory(nextHistory);
    persistSnapshotToProject(persistedSnap);
    if (project?.id) {
      void logProjectEvent({
        projectId: project.id,
        actorId: supabaseUser?.id || profile?.id,
        actorName: profile?.full_name || activeMemberName,
        type: 'bom_pushed_to_quote',
        title: `ExactRoofing BOM pushed to quote`,
        details: {
          target_quote_id: opts.targetQuoteId,
          area_m2: emittedEnvelope.areaM2,
          total_sheets: emittedEnvelope.totalSheets,
          revision: emittedEnvelope.revision,
          kind: emittedEnvelope.kind
        }
      });
    }
    onPushBomToQuote({
      ...opts,
      replaceExistingSections: opts.replaceExistingSections ?? true,
      revisionKind: emittedEnvelope.kind,
      envelope: emittedEnvelope,
      stillCaptureFailed: opts.stillCaptureFailed,
      bom: emittedEnvelope.bom,
      snapshot: persistedSnap,
      project
    });
  };

  const handleSelectStage = (nextStage: RoofLifecycleStage) => {
    const prevStage = lifecycleStage;
    setLifecycleStage(nextStage);
    setIsTemplateDropdownOpen(false);
    setIsMobileToolsOpen(false);
    setIsInstallViewsOpen(false);
    if (nextStage === 'installing') {
      setActiveTab('layout_results');
      setIsToolsDockOpen(false);
      setIsInspectorOpen(false);
      setIsAiDrawerOpen(false);
      setIsAiCopilotOpen(false);
    } else if (nextStage === 'measuring') {
      setActiveTab('measure_check');
      setIsMeasureExpanded(false);
        if (!isMobile) {
        setIsInspectorOpen(true);
        if (prevStage === 'installing') {
          setIsToolsDockOpen(true);
        }
      }
    } else if (nextStage === 'quoting') {
      if (
        activeTab === 'measure_check' ||
        activeTab === 'layout_results' ||
        activeTab === 'flashing_workshop'
      ) {
        setActiveTab('canvas_plan');
      }
      if (!isMobile && prevStage === 'installing') {
        setIsToolsDockOpen(true);
        setIsInspectorOpen(true);
      }
    }
  };

  const activePackList = lifecycleStage === 'installing' ? installPacks : roofingPacks;
  const nextIncompletePack = useMemo(
    () =>
      activePackList.find(
        (pk) => !installProgress.completedPlaneIds.includes(pk.planeId)
      ) || null,
    [activePackList, installProgress.completedPlaneIds]
  );

  const handleAdvanceNextInstallPack = () => {
    if (installGateBlocked) {
      handleSelectStage('measuring');
      triggerNotice('Lock a measure before install');
      return;
    }
    if (!nextIncompletePack) {
      setOrderModalTab('order_pack');
      setIsOrderModalOpen(true);
      return;
    }
    if (activeTab !== 'layout_results') {
      setActiveTab('layout_results');
      handleSelectPlane(nextIncompletePack.planeId);
      return;
    }
    const nextCompleted = [
      ...installProgress.completedPlaneIds,
      nextIncompletePack.planeId
    ];
    const nextProgress: RoofInstallProgress = {
      ...installProgress,
      completedPlaneIds: nextCompleted,
      lastUpdatedAt: new Date().toISOString()
    };
    handleUpdateInstallProgress(nextProgress);
    const upcoming = activePackList.find(
      (pk) => !nextCompleted.includes(pk.planeId)
    );
    if (upcoming) {
      handleSelectPlane(upcoming.planeId);
      triggerNotice(`✓ Face ${nextIncompletePack.code} complete · Next: Face ${upcoming.code}`);
    } else {
      triggerNotice(`✓ All ${activePackList.length} packs completed`);
    }
  };

  const handleUpdateInstallProgress = (nextProgress: RoofInstallProgress) => {
    setInstallProgress(nextProgress);
    if (activeMeasuredEnvelope) {
      const snap = buildCurrentSnapshot({
        installProgress: nextProgress,
        planes: activeMeasuredEnvelope.model.planes,
        layout: activeMeasuredEnvelope.model.layout,
        bom: activeMeasuredEnvelope.bom,
        orderPack: activeMeasuredEnvelope.orderPack,
        envelopeSnapshot,
        envelopeHistory
      });
      persistSnapshotToProject(snap);
      return;
    }
    const snap = buildCurrentSnapshot({ installProgress: nextProgress });
    persistSnapshotToProject(snap);
  };

  const handleInstallSelectPlaneTap = (planeId: string) => {
    handleSelectPlane(planeId);
  };

  const activeFlashingLine = useMemo(
    () => assignableLines.find((l) => l.lineId === activeFlashingLineId) || null,
    [assignableLines, activeFlashingLineId]
  );

  const designerProject = useMemo(
    () =>
      ({
        ...(project || {
          id: 'exact-roofing-temp',
          projectNumber: 'ER-2026',
          title: 'Exact Roofing Plan',
          material: 'Kiwicolour® Vitor+ PVDF (The Roofing Store)',
          colorName: 'FlaxPod'
        }),
        flashingProfiles: libraryProfiles
      } as Project),
    [project, libraryProfiles]
  );

  const handleSaveFlashingAssignment = (assignment: RoofFlashingAssignment) => {
    const matchedLine = assignableLines.find((l) => l.lineId === assignment.lineId);
    const enrichedAssignment: RoofFlashingAssignment = {
      ...assignment,
      ...(assignment.pitchDeg === undefined && matchedLine?.pitchesDeg?.[0] !== undefined
        ? { pitchDeg: matchedLine.pitchesDeg[0] }
        : {}),
      ...(assignment.eaveHeightM === undefined && matchedLine?.eaveHeightM !== undefined
        ? { eaveHeightM: matchedLine.eaveHeightM }
        : {})
    };
    const nextAssignments = [
      ...flashingAssignments.filter((a) => a.lineId !== enrichedAssignment.lineId),
      enrichedAssignment
    ];
    const nextConflicts = flashingConflicts.filter((c) => c.lineId !== enrichedAssignment.lineId);
    setLastAssignedLineId(enrichedAssignment.lineId);
    commitRecomputedGeometry({
      levels,
      planes,
      flashingAssignments: nextAssignments,
      previousFlashingConflicts: nextConflicts,
      isFacesDirty
    });
    triggerNotice(`✓ Assigned ${enrichedAssignment.profileName} to ${enrichedAssignment.lineLabel}`);
  };

  const handleDismissFlashingConflict = (lineId: string) => {
    const nextAssignments = flashingAssignments.filter((a) => a.lineId !== lineId);
    const nextConflicts = flashingConflicts.filter((c) => c.lineId !== lineId);
    commitRecomputedGeometry({
      levels,
      planes,
      flashingAssignments: nextAssignments,
      previousFlashingConflicts: nextConflicts,
      isFacesDirty
    });
    triggerNotice('Removed conflicting manual flashing override from takeoff');
  };

  const handleKeepFlashingConflictOverride = (lineId: string) => {
    const nextConflicts = flashingConflicts.map((c) =>
      c.lineId === lineId ? { ...c, keptOverride: true } : c
    );
    commitRecomputedGeometry({
      levels,
      planes,
      flashingAssignments,
      previousFlashingConflicts: nextConflicts,
      isFacesDirty
    });
    triggerNotice('Kept manual override (excluded from BOM until reassigned or rebuilt)');
  };

  const handleRebuildFlashingFromRule = (lineId: string) => {
    const line = assignableLines.find((l) => l.lineId === lineId);
    if (!line) {
      triggerNotice('Cannot rebuild from rule: roof edge no longer exists.');
      return;
    }
    const rebuilt = assignStandardFlashings(
      [line],
      flashingRuleContext,
      libraryProfiles,
      effectiveRuleSet,
      []
    );
    const rebuiltAssign = rebuilt.assignments[0];
    if (!rebuiltAssign) {
      triggerNotice(`No active flashing rule found for ${line.flashingKind} on "${line.label}".`);
      return;
    }
    const nextAssignments = [
      ...flashingAssignments.filter((a) => a.lineId !== lineId),
      rebuiltAssign
    ];
    const nextConflicts = flashingConflicts.filter((c) => c.lineId !== lineId);
    commitRecomputedGeometry({
      levels,
      planes,
      flashingAssignments: nextAssignments,
      previousFlashingConflicts: nextConflicts,
      isFacesDirty
    });
    triggerNotice(`✓ Rebuilt "${line.label}" from ${rebuiltAssign.profileName} rule`);
  };

  const handleRemoveFlashingAssignment = (lineId: string) => {
    const nextAssignments = flashingAssignments.filter((a) => a.lineId !== lineId);
    const nextConflicts = flashingConflicts.filter((c) => c.lineId !== lineId);
    commitRecomputedGeometry({
      levels,
      planes,
      flashingAssignments: nextAssignments,
      previousFlashingConflicts: nextConflicts,
      isFacesDirty
    });
    triggerNotice('Removed flashing assignment');
  };

  const handleAssignFromDrawingSuite = (profile: FlashingProfile) => {
    if (!drawingSuiteSession) return;
    saveProfileToSharedFlashingLibrary(profile);
    if (project && onUpdateProject) {
      const existingProjProfiles = project.flashingProfiles || [];
      const nextProjProfiles = existingProjProfiles.some((p) => p.id === profile.id)
        ? existingProjProfiles.map((p) => (p.id === profile.id ? profile : p))
        : [profile, ...existingProjProfiles];
      onUpdateProject({ ...project, flashingProfiles: nextProjProfiles });
    }
    setLibraryVersion((v) => v + 1);

    const targetLine = drawingSuiteSession.line;
    const breakdown = computeFlashingPieceBreakdown(
      targetLine.trueSlopeLengthM,
      targetLine.flashingKind
    );
    const specs = extractAssignmentFlashingSpecs(profile, targetLine.flashingKind);
    const pieceLengthMm = Math.max(100, Math.round(breakdown.recommendedPieceLengthM * 1000));
    const pieceLengthLm = +(pieceLengthMm / 1000).toFixed(3);

    const assignment: RoofFlashingAssignment = {
      id: `assign-${targetLine.lineId}`,
      lineId: targetLine.lineId,
      lineLabel: targetLine.label,
      flashingKind: targetLine.flashingKind,
      profileId: profile.id,
      profileName: profile.name,
      productCode: specs.productCode,
      developedBlankWidthMm: specs.developedBlankWidthMm,
      girthTier: specs.girthTier,
      bendCount: specs.bendCount,
      keyAnglesDeg: specs.keyAnglesDeg,
      hasHemCrush: specs.hasHemCrush,
      material: profile.material || project?.material || '0.55mm ColorCote Vitor+',
      colorName: profile.colorName || project?.colorName || 'FlaxPod',
      planLengthM: targetLine.planLengthM,
      trueSlopeLengthM: targetLine.trueSlopeLengthM,
      pieceLengthLm,
      pieceLengthMm,
      quantity: breakdown.recommendedQuantity,
      totalLinearMetres: +(breakdown.recommendedQuantity * pieceLengthLm).toFixed(3),
      notes: getDefaultMitreNotes(targetLine.flashingKind),
      source: 'user',
      assignedAt: new Date().toISOString(),
      orderedToWorkshop: false,
      orderedToCrm: false
    };

    handleSaveFlashingAssignment(assignment);
    setDrawingSuiteSession(null);
  };

  const selectedPlane = useMemo(() => {
    return planes.find((p) => p.id === selectedPlaneId) || null;
  }, [planes, selectedPlaneId]);

  const selectedAsset = useMemo(() => {
    return assets.find((a) => a.id === selectedAssetId) || null;
  }, [assets, selectedAssetId]);

  const selectedPitchBreak = useMemo(() => {
    return pitchBreaks.find((pb) => pb.id === selectedPitchBreakId) || null;
  }, [pitchBreaks, selectedPitchBreakId]);

  const templateDropdownMenu = isTemplateDropdownOpen && (
    <div className="absolute top-full left-0 mt-1.5 w-64 bg-surface border border-line rounded-xl p-1.5 shadow-none z-50 animate-in fade-in slide-in-from-top-1 space-y-0.5 max-h-[75vh] overflow-y-auto">
      <div className="px-2 py-1 text-[11px] font-mono uppercase text-muted font-bold">
        Actions &amp; Tools
      </div>
      {!isReadOnlyGeometry && (
        <button
          type="button"
          onClick={() => {
            setIsTemplateDropdownOpen(false);
            handleBuildWallFaces();
          }}
          className="w-full text-left px-2.5 py-2 rounded-xl text-xs font-bold flex items-center justify-between gap-2 text-warning hover:bg-cobalt-hover-tint transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-2">
            <Building2 className="w-3.5 h-3.5 text-warning" />
            <span>{wallPlan?.facets.length ? 'Refresh walls from roof' : 'Build walls from roof'}</span>
          </span>
          {wallPlan && wallPlan.facets.length > 0 && (
            <span className="text-[11px] font-mono text-warning">{wallPlan.facets.length}</span>
          )}
        </button>
      )}

      <button
        type="button"
        onClick={() => {
          setIsTemplateDropdownOpen(false);
          handleOpenWallElevationVerb();
        }}
        className={`w-full text-left px-2.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer ${
          activeTab === 'wall_plan'
            ? 'bg-cobalt text-white'
            : 'text-ink hover:bg-raised'
        }`}
      >
        <Sliders className="w-3.5 h-3.5 text-warning" />
        <span>Edit wall openings &amp; elevation</span>
      </button>

      <button
        type="button"
        onClick={() => {
          setIsTemplateDropdownOpen(false);
          setActiveTab('view_3d');
        }}
        className={`w-full text-left px-2.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer ${
          activeTab === 'view_3d'
            ? 'bg-cobalt text-white'
            : 'text-ink hover:bg-raised'
        }`}
      >
        <Box className="w-3.5 h-3.5 text-cobalt" />
        <span>Inspect 3D model</span>
      </button>

      <button
        type="button"
        onClick={() => {
          setIsTemplateDropdownOpen(false);
          handleGenerateLayoutClick();
        }}
        className={`w-full text-left px-2.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer ${
          activeTab === 'layout_results'
            ? 'bg-cobalt text-white'
            : 'text-ink hover:bg-raised'
        }`}
      >
        <Scissors className="w-3.5 h-3.5 text-cobalt" />
        <span>View sheet cuts &amp; offcuts</span>
      </button>

      <button
        type="button"
        onClick={() => {
          setIsTemplateDropdownOpen(false);
          setActiveTab('roof_lay');
        }}
        className={`w-full text-left px-2.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer ${
          activeTab === 'roof_lay'
            ? 'bg-cobalt text-white'
            : 'text-ink hover:bg-raised'
        }`}
      >
        <ListOrdered className="w-3.5 h-3.5 text-cobalt" />
        <span>Roof lay on site</span>
      </button>

      <button
        type="button"
        onClick={() => {
          setIsTemplateDropdownOpen(false);
          setActiveTab('flashing_workshop');
        }}
        className={`w-full text-left px-2.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer ${
          activeTab === 'flashing_workshop'
            ? 'bg-cobalt text-white'
            : 'text-ink hover:bg-raised'
        }`}
      >
        <Ruler className="w-3.5 h-3.5 text-cobalt" />
        <span>Open flashings workshop</span>
      </button>

      {!isReadOnlyGeometry && (
        <>
          <button
            type="button"
            onClick={() => {
              setIsTemplateDropdownOpen(false);
              handleRunTakeoffPlaybook();
            }}
            className="w-full text-left px-2.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 text-success hover:bg-success-tint transition-colors cursor-pointer"
          >
            <Play className="w-3.5 h-3.5 text-success" />
            <span>Run takeoff</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setIsTemplateDropdownOpen(false);
              handleAssignStandardFlashings();
            }}
            className="w-full text-left px-2.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 text-warning hover:bg-cobalt-hover-tint transition-colors cursor-pointer"
          >
            <Ruler className="w-3.5 h-3.5 text-warning" />
            <span>Assign standard flashings</span>
          </button>
        </>
      )}

      {lifecycleStage !== 'installing' && !measureLocked && (
        <button
          type="button"
          onClick={() => {
            setIsTemplateDropdownOpen(false);
            setIsFlashingRulesModalOpen(true);
          }}
          className="w-full text-left px-2.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 text-cobalt hover:bg-cobalt-tint transition-colors cursor-pointer"
        >
          <Sliders className="w-3.5 h-3.5 text-cobalt" />
          <span>Flashing rules (Admin)</span>
        </button>
      )}

      {!measureLocked && lifecycleStage !== 'installing' && (
        <button
          type="button"
          onClick={() => {
            setIsTemplateDropdownOpen(false);
            setIsAiCopilotOpen(true);
          }}
          className="w-full text-left px-2.5 py-2 min-h-11 rounded-xl text-xs font-bold flex items-center gap-2 text-cobalt hover:bg-cobalt-tint transition-colors cursor-pointer"
        >
          <Sparkles className="w-3.5 h-3.5 text-cobalt" />
          <span>AI Copilot &amp; NZBC Audit</span>
        </button>
      )}

      {!isReadOnlyGeometry && canUndo && (
        <button
          type="button"
          onClick={() => {
            handleUndo();
            setIsTemplateDropdownOpen(false);
          }}
          className="w-full text-left px-2.5 py-2 rounded-xl text-xs font-bold flex items-center justify-between gap-2 text-warning hover:bg-raised transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-2">
            <Undo2 className="w-3.5 h-3.5" />
            <span>Undo Last Edit</span>
          </span>
          <span className="text-[11px] font-mono text-muted">⌘Z</span>
        </button>
      )}

      {!isReadOnlyGeometry && (
        <>
          <div className="my-1 border-t border-line" />

          <div className="px-2 py-1 text-[11px] font-mono uppercase text-muted font-bold">
            Roof Presets
          </div>
          {[
            { key: 'rectangle_14x10' as const, label: '14 m × 10m Hip & Ridge' },
            { key: 'l_shape_standard' as const, label: 'L-Shape Valley & Hips' },
            { key: 'straight_gable' as const, label: 'Classic Duo-Pitch Gable' },
            { key: 't_shape' as const, label: 'T-Shape Villa' },
            { key: 'two_storey_split' as const, label: '2-Storey Upper + Lower' },
            { key: 'cascading_terrace' as const, label: 'Cascading Terraced Roof' }
          ].map((item) => (
            <button
              key={item.key}
              onClick={() => handleSelectPreset(item.key)}
              className={`w-full text-left px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center justify-between transition-colors cursor-pointer ${
                selectedPreset === item.key
                  ? 'bg-cobalt text-white'
                  : 'text-ink-2 hover:bg-raised hover:text-ink'
              }`}
            >
              <span>{item.label}</span>
              {selectedPreset === item.key && <span className="text-[11px]">✓</span>}
            </button>
          ))}

          <div className="my-1 border-t border-line" />

          <button
            onClick={() => {
              setIsTemplateDropdownOpen(false);
              setActiveTab('canvas_plan');
              setOpenPlanModalSignal((s) => s + 1);
            }}
            className="w-full text-left px-2.5 py-2 rounded-xl text-xs font-bold text-warning hover:bg-cobalt-hover-tint flex items-center gap-2 transition-colors cursor-pointer"
          >
            <FileImage className="w-3.5 h-3.5" />
            <span>Architectural Plan (2-Pt Scale)</span>
          </button>

          <button
            onClick={() => {
              setIsTemplateDropdownOpen(false);
              setIsPlanTriageOpen(true);
            }}
            className="w-full text-left px-2.5 py-2 rounded-xl text-xs font-bold text-cobalt hover:bg-cobalt-tint flex items-center gap-2 transition-colors cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Plan Triage (PDF)</span>
          </button>

          <button
            onClick={() => {
              setIsTemplateDropdownOpen(false);
              setIsAerialModalOpen(true);
            }}
            className="w-full text-left px-2.5 py-2 rounded-xl text-xs font-bold text-cobalt hover:bg-cobalt-tint flex items-center gap-2 transition-colors cursor-pointer"
          >
            <Compass className="w-3.5 h-3.5" />
            <span>Measure from Aerial (LINZ)</span>
          </button>

          <button
            onClick={() => {
              setIsTemplateDropdownOpen(false);
              setIsImportModalOpen(true);
            }}
            className="w-full text-left px-2.5 py-2 rounded-xl text-xs font-bold text-cobalt hover:bg-cobalt-tint flex items-center gap-2 transition-colors cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Import (SVG / DXF / JSON)</span>
          </button>

          <button
            onClick={handleStartBlank}
            className="w-full text-left px-2.5 py-2 rounded-xl text-xs font-bold text-success hover:bg-success-tint flex items-center gap-2 transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Draw From Scratch (Blank)</span>
          </button>
        </>
      )}
    </div>
  );

  const measureGuide: { does: string; needs: string; next: string; action: string; tab: ExactRoofingHubTab; lock?: boolean; toggleTools?: boolean } = (() => {
    if (activeTab === 'measure_check') {
      return {
        does: 'Measure check. Shows what is still open before the measure can lock.',
        needs: completenessReport.blockersCount > 0
          ? `${completenessReport.blockersCount} blocker${completenessReport.blockersCount === 1 ? '' : 's'} need attention.`
          : 'Nothing blocks the lock.',
        next: completenessReport.blockersCount > 0 ? 'Fix each blocker below, then lock the measure.' : 'Lock the measure when the checked numbers look right.',
        action: completenessReport.blockersCount > 0 ? 'Open Plan' : 'Lock measure',
        tab: completenessReport.blockersCount > 0 ? 'canvas_plan' : 'measure_check',
        lock: completenessReport.blockersCount === 0
      };
    }
    if (activeTab === 'view_3d') {
      return {
        does: '3D roof view. Shows the roof faces, pitch and walls from this measure.',
        needs: planes.length > 0 ? 'A built roof model is loaded.' : 'No roof faces yet. Build or trace the roof in Plan first.',
        next: planes.length > 0 ? 'Check the faces and walls here, then continue to Order.' : 'Open Plan to trace or draw the roof.',
        action: 'Open Plan',
        tab: 'canvas_plan'
      };
    }
    if (activeTab === 'wall_plan') {
      return {
        does: 'Walls. Plan and elevation show the wall list, openings, cladding and flashings for each wall.',
        needs: wallPlan?.facets.length ? `${wallPlan.facets.length} wall${wallPlan.facets.length === 1 ? '' : 's'} built from the roof.` : 'No walls yet. Build the walls from the roof first.',
        next: wallPlan?.facets.length ? 'Pick a wall in the list, then check its openings and profile.' : 'Use Build walls in Tools to create the wall list.',
        action: 'Open Plan',
        tab: 'canvas_plan'
      };
    }
    if (activeTab === 'layout_results') {
      return {
        does: 'Sheet cuts. Shows the practical cut list and sheet lengths for this measure.',
        needs: layoutResult ? 'A sheet layout is calculated.' : 'No sheet layout yet. Run takeoff first.',
        next: 'Check the cut list, then save the measure.',
        action: 'Open Check',
        tab: 'measure_check'
      };
    }
    if (activeTab === 'roof_lay') {
      return {
        does: 'Roof lay. Sets the start face and sheet order for the crew.',
        needs: planes.length > 0 ? 'A built roof model is loaded.' : 'No roof faces yet.',
        next: 'Check the sheet order, then save the start face.',
        action: 'Open Plan',
        tab: 'canvas_plan'
      };
    }
    return {
      does: 'Roof plan. Draw or trace the roof, then check faces, edges and walls here.',
      needs: planes.length > 0
        ? `${planes.length} face${planes.length === 1 ? '' : 's'} built · ${formatAreaM2(planes.reduce((sum, plane) => sum + (plane.area || 0), 0))}.`
        : 'No roof model yet. Trace a plan, use Aerial, or draw a blank roof in Tools.',
      next: planes.length > 0
        ? 'Check the face list in Inspector or open Check for blockers.'
        : 'Open Tools and choose Trace roof, Aerial measure, Import, or Draw blank roof.',
      action: planes.length > 0 ? 'Open Check' : 'Open Tools',
      tab: planes.length > 0 ? 'measure_check' : 'canvas_plan',
      toggleTools: planes.length === 0
    };
  })();

  // ============================================================================
  // MOBILE PWA FLUID FULL-SCREEN EXPERIENCE
  // ============================================================================
  if (isMobile) {
    const mobileRootClass = isFullscreen
      ? 'fixed inset-0 z-[75] h-[100dvh] w-full flex flex-col bg-paper text-ink font-sans select-none overflow-hidden'
      : embedded
      ? 'flex-1 min-h-0 h-full w-full flex flex-col bg-paper text-ink font-sans select-none overflow-hidden relative'
      : 'h-[100dvh] w-full flex flex-col bg-paper text-ink font-sans select-none overflow-hidden';

    return (
      <div className={mobileRootClass}>
        {/* Floating Toast Notice */}
        {notice && (
          <div className="fixed top-14 left-3 right-3 z-[85] bg-success-tint text-success border border-success/30 px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center justify-between shadow-none">
            <div className="flex items-center gap-2 truncate">
              <CheckCircle2 className="w-4 h-4 text-success shrink-0" />
              <span className="truncate">{notice}</span>
            </div>
            <button onClick={() => setNotice(null)} className="min-h-[36px] min-w-[36px] flex items-center justify-center text-success ml-2 font-bold">
              ✕
            </button>
          </div>
        )}
        {(layoutComputing || pipelineBuildStatus || isSaving || isTakeoffRunning || auditComputing) && (
          <div className="fixed top-14 right-3 z-[84] inline-flex items-center gap-1.5 rounded-full bg-surface border border-line px-3 py-1.5 text-[11px] font-bold text-ink shadow-none pointer-events-none">
            <Loader2 className="w-3.5 h-3.5 text-cobalt animate-spin" />
            <span>
              {pipelineBuildStatus?.label ||
                (isSaving
                  ? 'Saving roof plan…'
                  : isTakeoffRunning
                  ? 'Running takeoff…'
                  : auditComputing
                  ? 'Auditing engine…'
                  : 'Building sheet plan…')}
            </span>
          </div>
        )}
        {pendingAutoLinesConfirm && !isReadOnlyGeometry && (
          <div className="fixed top-14 left-3 right-3 z-[86] bg-surface border border-warning/30 text-ink px-3.5 py-2.5 rounded-xl text-xs flex flex-col gap-2 shadow-none">
            <div className="font-bold text-warning">
              Replace {pendingAutoLinesConfirm.existingLineCount} existing roof lines &amp; rebuild{' '}
              {pendingAutoLinesConfirm.existingPlaneCount} faces?
            </div>
            <div className="flex items-center gap-2 justify-end">
              <button
                type="button"
                onClick={() => setPendingAutoLinesConfirm(null)}
                className="min-h-[44px] px-3 rounded-lg bg-raised hover:bg-sunken text-ink font-semibold cursor-pointer"
              >
                Keep Existing
              </button>
              <button
                type="button"
                onClick={() => executeAutoLines(pendingAutoLinesConfirm.targetIds)}
                className="min-h-[44px] px-3 rounded-lg bg-cobalt hover:bg-cobalt-hover text-white font-bold cursor-pointer"
              >
                Overwrite Lines
              </button>
            </div>
          </div>
        )}

        {/* Slim Single-Row Mobile Bench Control Strip */}
        <header
          className={`shrink-0 bg-surface border-b border-line px-1.5 sm:px-2.5 py-1 z-30 ${
            !embedded || isFullscreen ? 'pt-[calc(0.4rem+env(safe-area-inset-top))]' : ''
          }`}
        >
          <div className="flex items-center justify-between gap-1 min-w-0">
            <div className="flex items-center gap-1 min-w-0 flex-1">
              {onBackToJob && project && !embedded && (
                <button
                  type="button"
                  onClick={() => onBackToJob(project.id)}
                  className="min-h-[44px] px-2.5 flex items-center justify-center gap-1 rounded-lg bg-surface hover:bg-raised text-ink border border-line text-xs font-bold cursor-pointer shrink-0 whitespace-nowrap"
                  title="Back to Job Home"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Job</span>
                </button>
              )}

              {onOpenMobileMenu && !embedded && (
                <button
                  onClick={onOpenMobileMenu}
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg bg-surface hover:bg-raised text-ink border border-line cursor-pointer shrink-0"
                  aria-label="Open Navigation Menu"
                >
                  <Menu className="w-4 h-4" />
                </button>
              )}

              {/* Combined Stage, Actions & Templates Pop-Out Hub Menu */}
              <div className="relative shrink-0" ref={mobileHubMenuRef}>
                <button
                  type="button"
                  onClick={() => setIsMobileHubMenuOpen((v) => !v)}
                  className="min-h-[44px] px-2 rounded-lg bg-surface border border-line text-ink text-xs font-bold flex items-center gap-1 cursor-pointer"
                >
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      lifecycleStage === 'quoting'
                        ? 'bg-cobalt'
                        : lifecycleStage === 'measuring'
                        ? 'bg-cobalt'
                        : 'bg-success'
                    }`}
                  />
                  <span className="truncate">
                    {lifecycleStage === 'quoting'
                      ? 'Quote'
                      : lifecycleStage === 'measuring'
                      ? measureLocked
                        ? 'Locked'
                        : 'Measure'
                      : 'Install'}
                  </span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-ink-2 shrink-0 transition-transform ${
                      isMobileHubMenuOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {isMobileHubMenuOpen && (
                  <div className="absolute top-full left-0 mt-1.5 w-72 max-w-[calc(100vw-20px)] bg-surface  border border-cobalt rounded-xl p-2.5 shadow-none space-y-2.5 z-50 animate-in fade-in slide-in-from-top-1 max-h-[75dvh] overflow-y-auto overscroll-contain">
                    {/* 1. Stage Switcher */}
                    <div className="space-y-1">
                      <div className="text-[11px] font-mono uppercase text-ink-2 font-bold px-1">
                        Job Stage
                      </div>
                      <div className="grid grid-cols-3 gap-1 p-0.5 bg-raised rounded-xl border border-line">
                        {(['quoting', 'measuring', 'installing'] as const).map((st) => (
                          <button
                            key={st}
                            type="button"
                            onClick={() => {
                              handleSelectStage(st);
                              setIsMobileHubMenuOpen(false);
                            }}
                            className={`min-h-[44px] rounded-lg text-[11px] font-bold capitalize transition-all cursor-pointer flex items-center justify-center gap-1 ${
                              lifecycleStage === st
                                ? st === 'quoting'
                                  ? 'bg-cobalt text-white'
                                  : st === 'measuring'
                                  ? 'bg-cobalt text-white'
                                  : 'bg-cobalt text-white'
                                : 'text-ink-2 hover:text-ink'
                            }`}
                          >
                            {st === 'measuring' && measureLocked && <Lock className="w-2.5 h-2.5" />}
                            <span>{st === 'quoting' ? 'Quote' : st === 'measuring' ? 'Measure' : 'Install'}</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Quick Stage Lock / Unlock / Save / Fullscreen Controls */}
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          handleSaveToProject();
                          setIsMobileHubMenuOpen(false);
                        }}
                        disabled={isSaving}
                        className="min-h-[44px] px-2 rounded-xl bg-success-tint border border-success/30 text-success text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                      >
                        {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                        <span>{isSaving ? 'Saving…' : 'Save Stage'}</span>
                      </button>

                      {embedded ? (
                        <button
                          type="button"
                          onClick={() => {
                            setIsFullscreen(!isFullscreen);
                            setIsMobileHubMenuOpen(false);
                          }}
                          className="min-h-[44px] px-2 rounded-xl bg-surface border border-line text-cobalt text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                          <span>{isFullscreen ? 'Exit Full' : 'Fullscreen'}</span>
                        </button>
                      ) : lifecycleStage === 'measuring' && !measureLocked ? (
                        <button
                          type="button"
                          disabled={!completenessReport.canLockMeasure || !areaSanity.ok}
                          onClick={() => {
                            handleRequestLockMeasure();
                            setIsMobileHubMenuOpen(false);
                          }}
                          className="min-h-[44px] px-2 rounded-xl bg-warning-tint border border-warning/30 text-warning disabled:bg-raised disabled:border-line disabled:text-muted disabled:cursor-not-allowed text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Lock className="w-3.5 h-3.5" />
                          <span>Lock Measure</span>
                        </button>
                      ) : measureLocked ? (
                        <button
                          type="button"
                          onClick={() => {
                            handleUnlockMeasure();
                            setIsMobileHubMenuOpen(false);
                          }}
                          className="min-h-[44px] px-2 rounded-xl bg-warning-tint border border-warning/30 text-warning text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Unlock className="w-3.5 h-3.5" />
                          <span>Unlock</span>
                        </button>
                      ) : lifecycleStage !== 'installing' ? (
                        <button
                          type="button"
                          onClick={() => {
                            setOrderModalTab(lifecycleStage === 'quoting' && onPushBomToQuote ? 'quote' : 'orders');
                            setIsOrderModalOpen(true);
                            setIsMobileHubMenuOpen(false);
                          }}
                          className="min-h-[44px] px-2 rounded-xl bg-surface border border-line text-success text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <ShoppingCart className="w-3.5 h-3.5" />
                          <span>Orders &amp; BOM</span>
                        </button>
                      ) : (
                        <div className="min-h-[44px] px-2 rounded-xl bg-surface border border-success/30 text-success text-[11px] font-bold flex items-center justify-center gap-1.5">
                          <Lock className="w-3.5 h-3.5" />
                          <span>Spec Locked</span>
                        </div>
                      )}
                    </div>

                    {measureLocked && embedded && (
                      <button
                        type="button"
                        onClick={() => {
                          handleUnlockMeasure();
                          setIsMobileHubMenuOpen(false);
                        }}
                        className="w-full min-h-[44px] rounded-xl bg-warning-tint border border-warning/30 text-warning text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Unlock className="w-3.5 h-3.5" />
                        <span>Unlock Measure for Variations</span>
                      </button>
                    )}

                    {/* 2. Active Job Context (Locked when entered from Job Home; selectable only in standalone) */}
                    {project && onBackToJob && !embedded ? (
                      <div className="space-y-1">
                        <div className="text-[11px] font-mono uppercase text-ink-2 font-bold px-1">
                          Active Job
                        </div>
                        <div className="px-2.5 py-2 rounded-xl bg-raised border border-line text-xs font-bold text-ink truncate">
                          {project.projectNumber} · {project.clientName} — {project.title}
                        </div>
                      </div>
                    ) : (
                      projects.length > 0 &&
                      onSelectProject && (
                        <div className="space-y-1">
                          <div className="text-[11px] font-mono uppercase text-ink-2 font-bold px-1">
                            Active Job
                          </div>
                          <select
                            value={project?.id || ''}
                            onChange={(e) => {
                              onSelectProject(e.target.value);
                              setIsMobileHubMenuOpen(false);
                            }}
                            className="w-full min-h-[44px] bg-raised border border-line rounded-xl px-2.5 text-xs font-bold text-ink outline-none"
                            aria-label="Select Project"
                          >
                            {projects.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.projectNumber} · {p.title}
                              </option>
                            ))}
                          </select>
                        </div>
                      )
                    )}

                    {lifecycleStage !== 'installing' && (
                      <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            setIsMobileHubMenuOpen(false);
                            handleGenerateLayoutClick();
                          }}
                          className="min-h-[44px] px-2 rounded-xl bg-surface border border-line text-cobalt text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Scissors className="w-3.5 h-3.5" />
                          <span>Cuts &amp; Offcuts</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setIsMobileHubMenuOpen(false);
                            setActiveTab('flashing_workshop');
                          }}
                          className="min-h-[44px] px-2 rounded-xl bg-surface border border-line text-cobalt text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Ruler className="w-3.5 h-3.5" />
                          <span>Flashings</span>
                        </button>
                      </div>
                    )}

                    {/* 3. Roof Templates & Import (when editable) */}
                    {!isReadOnlyGeometry && (
                      <div className="space-y-1.5 pt-1.5 border-t border-line">
                        <div className="text-[11px] font-mono uppercase text-ink-2 font-bold px-1">
                          Shapes &amp; Import
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          {[
                            { key: 'rectangle_14x10' as const, label: 'Hip & Ridge' },
                            { key: 'l_shape_standard' as const, label: 'L-Shape' },
                            { key: 'straight_gable' as const, label: 'Duo Gable' },
                            { key: 't_shape' as const, label: 'T-Shape' },
                            { key: 'two_storey_split' as const, label: '2-Storey Split' },
                            { key: 'cascading_terrace' as const, label: 'Terraced Z' }
                          ].map((item) => (
                            <button
                              key={item.key}
                              type="button"
                              onClick={() => {
                                handleSelectPreset(item.key);
                                setIsMobileHubMenuOpen(false);
                              }}
                              className={`min-h-[44px] px-2.5 rounded-xl text-[11px] font-bold text-left truncate cursor-pointer border ${
                                selectedPreset === item.key
                                  ? 'bg-cobalt-tint border-line-strong text-ink'
                                  : 'bg-surface border-line text-ink'
                              }`}
                            >
                              {item.label}
                            </button>
                          ))}
                        </div>
                        <div className="grid grid-cols-2 gap-1.5 pb-1">
                          <button
                            type="button"
                            onClick={() => {
                              setIsMobileHubMenuOpen(false);
                              setIsAerialModalOpen(true);
                            }}
                            className="min-h-[44px] px-2 rounded-xl bg-cobalt-tint border border-line-strong text-cobalt text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer"
                          >
                            <Compass className="w-3.5 h-3.5 shrink-0" />
                            <span>Aerial</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setIsMobileHubMenuOpen(false);
                              setIsPlanTriageOpen(true);
                            }}
                            className="min-h-[44px] px-2 rounded-xl bg-cobalt-tint border border-line-strong text-cobalt text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer"
                          >
                            <FileText className="w-3.5 h-3.5 shrink-0" />
                            <span>Plan Triage</span>
                          </button>
                        </div>
                        <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                          <button
                            type="button"
                            onClick={() => {
                              setIsMobileHubMenuOpen(false);
                              setIsImportModalOpen(true);
                            }}
                            className="min-h-[44px] px-2 rounded-xl bg-surface border border-line text-cobalt text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer"
                          >
                            <Upload className="w-3.5 h-3.5" />
                            <span>Import CAD</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              handleStartBlank();
                              setIsMobileHubMenuOpen(false);
                            }}
                            className="min-h-[44px] px-2 rounded-xl bg-surface border border-line text-success text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>Draw Blank</span>
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setIsMobileHubMenuOpen(false);
                            setActiveTab('canvas_plan');
                            setOpenPlanModalSignal((s) => s + 1);
                          }}
                          className="w-full min-h-[44px] px-2 rounded-xl bg-warning-tint border border-warning/30 text-warning text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <FileImage className="w-3.5 h-3.5" />
                          <span>Load Plan (2-Pt Scale)</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
            {/* Right Cluster: Tools + Inspect + 1 Primary CTA Per Stage + Utility */}
            <div className="flex items-center gap-1 shrink-0">
              {embedded && !isFullscreen && lifecycleStage !== 'installing' && (
                <button
                  type="button"
                  onClick={() => setIsMobileToolsOpen((v) => !v)}
                  className={`min-h-[44px] min-w-[44px] px-2 rounded-lg border flex items-center justify-center text-xs font-semibold cursor-pointer transition-colors ${
                    isMobileToolsOpen ||
                    activeTab === 'wall_plan' ||
                    activeTab === 'layout_results' ||
                    activeTab === 'flashing_workshop'
                      ? 'bg-cobalt-tint border-line-strong text-cobalt'
                      : 'bg-surface border-line text-ink hover:text-ink'
                  }`}
                  aria-label="Measure Tools & Intake"
                  title="Measure Tools, Walls, Cuts & Flashings"
                >
                  <LayoutTemplate className="w-4 h-4 text-cobalt shrink-0" />
                </button>
              )}
              {embedded && !isFullscreen && (
                <button
                  type="button"
                  onClick={() => setIsInspectorOpen((v) => !v)}
                  className={`min-h-[44px] min-w-[44px] px-2 rounded-lg border flex items-center justify-center gap-1 text-xs font-semibold cursor-pointer transition-colors ${
                    isInspectorOpen
                      ? 'bg-cobalt-tint border-line-strong text-ink'
                      : 'bg-surface border-line text-ink hover:text-ink'
                  }`}
                  aria-label="Inspect Selection"
                  title={selectedPlane ? `Inspect Face ${selectedPlane.code}` : 'Inspect Roof & Wall Spec'}
                >
                  <Sliders className="w-4 h-4 text-cobalt shrink-0" />
                  {selectedPlane && (
                    <span className="font-mono text-[11px]">{selectedPlane.code}</span>
                  )}
                </button>
              )}

              {lifecycleStage === 'installing' ? (
                <>
                  <button
                    type="button"
                    onClick={handleAdvanceNextInstallPack}
                    className={`min-h-[44px] px-2.5 rounded-lg text-white text-xs font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                      installGateBlocked
                        ? 'bg-cobalt hover:bg-cobalt-hover'
                        : 'bg-cobalt hover:bg-cobalt-hover'
                    }`}
                  >
                    <Package className="w-3.5 h-3.5" />
                    <span>
                      {installGateBlocked
                        ? 'Lock'
                        : nextIncompletePack
                        ? `Pack ${nextIncompletePack.code}`
                        : 'Packs'}
                    </span>
                  </button>
                  {isFullscreen && embedded && (
                    <button
                      onClick={() => setIsFullscreen(false)}
                      className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg bg-surface hover:bg-raised text-cobalt border border-line cursor-pointer"
                      aria-label="Exit Fullscreen"
                    >
                      <Minimize2 className="w-4 h-4" />
                    </button>
                  )}
                </>
              ) : (
                <>
                  {(!embedded || isFullscreen) && (
                    <button
                      type="button"
                      onClick={() => setIsAiDrawerOpen(true)}
                      className="min-h-[44px] min-w-[44px] rounded-lg bg-surface hover:bg-raised border border-line text-cobalt flex items-center justify-center cursor-pointer"
                      aria-label="Open Assistant"
                    >
                      <Sparkles className="w-4 h-4" />
                    </button>
                  )}

                  {lifecycleStage === 'quoting' ? (
                    <button
                      onClick={() => {
                        setOrderModalTab('order_pack');
                        setIsOrderModalOpen(true);
                      }}
                      className="min-h-[44px] px-2.5 rounded-lg bg-cobalt hover:bg-cobalt-hover text-white text-xs font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      aria-label="Generate draft order"
                    >
                      <ShoppingCart className="w-3.5 h-3.5" />
                      <span>Order</span>
                    </button>
                  ) : !measureLocked ? (
                    <button
                      onClick={handleRequestLockMeasure}
                      disabled={!completenessReport.canLockMeasure || !areaSanity.ok}
                      className={`min-h-[44px] px-2.5 rounded-lg text-white text-xs font-bold flex items-center gap-1 whitespace-nowrap disabled:opacity-60 disabled:cursor-not-allowed ${
                        completenessReport.blockersCount > 0 || !areaSanity.ok
                          ? 'bg-cobalt hover:bg-cobalt-hover'
                          : 'bg-cobalt hover:bg-cobalt-hover cursor-pointer'
                      }`}
                      aria-label="Confirm and Lock Measure"
                    >
                      <Lock className="w-3.5 h-3.5" />
                      <span>
                        {completenessReport.blockersCount > 0 || !areaSanity.ok
                          ? `Fix (${Math.max(1, completenessReport.blockersCount)})`
                          : 'Lock'}
                      </span>
                    </button>
                  ) : (
                    <button
                      onClick={handleUnlockMeasure}
                      className="min-h-[44px] px-2.5 rounded-lg bg-warning-tint border border-warning/30 text-warning text-xs font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      aria-label="Unlock Measure"
                    >
                      <Unlock className="w-3.5 h-3.5" />
                      <span>Unlock</span>
                    </button>
                  )}

                  {isFullscreen && embedded && (
                    <button
                      onClick={() => setIsFullscreen(false)}
                      className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg bg-surface hover:bg-raised text-cobalt border border-line cursor-pointer"
                      aria-label="Exit Fullscreen"
                    >
                      <Minimize2 className="w-4 h-4" />
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        </header>

        {embedded && !isFullscreen && lifecycleStage !== 'installing' && (
          <nav aria-label="Measure views" className="shrink-0 border-b border-line bg-surface px-2 py-1.5">
            <SegmentedControl
              label="Measure view"
              value={isMobileToolsOpen ? 'tools' : (isAerialModalOpen ? 'aerial' : activeTab)}
              onChange={(id) => {
                if (id === 'tools') {
                  setIsMobileToolsOpen((open) => !open);
                  return;
                }
                setIsMobileToolsOpen(false);
                if (id === 'aerial') {
                  if (!isReadOnlyGeometry) setIsAerialModalOpen(true);
                  return;
                }
                if (id === 'measure_check') {
                  setIsMeasureExpanded(false);
                  setIsInspectorOpen(true);
                }
                setActiveTab(id as ExactRoofingHubTab);
              }}
              fullWidth
              size="sm"
              options={[
                { id: 'canvas_plan', label: 'Plan' },
                { id: 'aerial', label: 'Aerial', disabled: isReadOnlyGeometry },
                { id: 'view_3d', label: '3D' },
                { id: 'measure_check', label: 'Check' },
                { id: 'tools', label: 'Tools' }
              ]}
            />
          </nav>
        )}
        {/* Full-Bleed Active Viewport */}
        <main className="flex-1 min-h-0 relative overflow-hidden p-0 flex flex-col">
          {!isFullscreen && (
            <section
              data-testid="measure-purpose"
              aria-label="What this Measure view does"
              className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-line bg-surface px-3 py-2 text-xs text-ink-2"
            >
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-ink">{measureGuide.does}</p>
                <p className="mt-0.5 text-[11px] leading-snug text-muted">
                  {measureGuide.needs} <span className="text-ink-2">{measureGuide.next}</span>
                </p>
              </div>
              {(activeTab === 'canvas_plan' || activeTab === 'measure_check') && !isReadOnlyGeometry && (
                <button
                  type="button"
                  onClick={() => setIsPlanTriageOpen(true)}
                  className="inline-flex min-h-[44px] md:min-h-[36px] shrink-0 items-center rounded-lg border border-line bg-surface px-2.5 text-xs font-semibold text-cobalt transition-colors hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cobalt"
                >
                  Trace roof
                </button>
              )}
              <button
                type="button"
                data-testid="measure-next-step"
                onClick={() => {
                  if (measureGuide.toggleTools) {
                    setIsMobileToolsOpen((open) => !open);
                    setIsToolsDockOpen((open) => !open);
                    return;
                  }
                  if (measureGuide.lock) {
                    handleRequestLockMeasure();
                    return;
                  }
                  setActiveTab(measureGuide.tab);
                  if (measureGuide.tab === 'measure_check') {
                    setIsMeasureExpanded(false);
                    if (!isMobile) setIsInspectorOpen(true);
                  }
                }}
                className="inline-flex min-h-[44px] md:min-h-[36px] shrink-0 items-center rounded-lg border border-line bg-raised px-2.5 text-xs font-semibold text-cobalt transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cobalt"
              >
                {measureGuide.action}
              </button>
            </section>
          )}
          {activeTab === 'canvas_plan' && renderAerialSeedStatusBar()}
          {activeTab === 'canvas_plan' && (
                        <ExactRoofingCanvas
      theme="paper"
      outline={outline}
              skeleton={skeleton}
              planes={planes}
              levels={levels}
              activeLevelId={activeLevelId}
              onSelectLevel={handleSelectLevel}
              onAddLevel={handleAddLevel}
              onUpdateEdgeEaveHeight={handleUpdateEdgeEaveHeight}
              onUpdateEdgeWall={handleUpdateEdgeWall}
              onSetEdgeMode={handleSetEdgeMode}
              selectedPlaneId={selectedPlaneId}
              layout={layoutResult || undefined}
              startPlaneId={startPlaneId || layoutResult?.startPlaneId || null}
              assets={assets}
              pitchBreaks={pitchBreaks}
              selectedAssetId={selectedAssetId}
              selectedPitchBreakId={selectedPitchBreakId}
              onSetStartPlane={handleSetStartPlane}
              onSelectPlane={handleSelectPlane}
              onUpdatePlaneOrderedSheetLength={handleUpdatePlaneOrderedSheetLength}
              onUpdateOutline={handleUpdateOutline}
              onUpdateSkeleton={handleUpdateSkeleton}
              onSelectEdgeToDefine={(edge) => setSelectedEdgeForPlane(edge)}
              onDeletePlane={(planeId) => handleDeletePlanes([planeId])}
              onDeletePlanes={handleDeletePlanes}
              onBuildFacesFromClassification={handleBuildFacesFromClassification}
              onRunSkeletonKey={handleRunAutoLines}
              onClearToBlank={handleStartBlank}
              onToggleJunctionGable={handleToggleJunctionGable}
              onToggleEdgeGable={handleToggleEdgeGable}
              onAddAsset={handleAddAsset}
              onUpdateAsset={handleUpdateAsset}
              onDeleteAsset={handleDeleteAsset}
              onSelectAsset={handleSelectAsset}
              onAddPitchBreak={handleAddPitchBreak}
              onDeletePitchBreak={handleDeletePitchBreak}
              onSelectPitchBreak={handleSelectPitchBreak}
                flashingAssignments={flashingAssignments}
                assignableLines={assignableLines}
                onSelectLineForFlashing={
                  isReadOnlyGeometry ? undefined : (lineId) => setActiveFlashingLineId(lineId)
                }
                readOnlyGeometry={isReadOnlyGeometry}
                customSequenceMap={customSequenceMap}
                completedPlaneIds={installProgress.completedPlaneIds}
                onInstallSelectPlane={handleInstallSelectPlaneTap}
                onOpenAiAssistant={() => setIsAiDrawerOpen(true)}
                onOpenInspector={() => setIsInspectorOpen(true)}
                planUnderlay={planUnderlay}
                projectPlans={projectPlans}
                onUpdatePlanUnderlay={setPlanUnderlay}
                openPlanModalSignal={openPlanModalSignal}
                selectedPlaneIds={selectedPlaneIds}
                onChangeSelectedPlaneIds={setSelectedPlaneIds}
                selectedEdgeIds={selectedEdgeIds}
                onChangeSelectedEdgeIds={setSelectedEdgeIds}
                selectedSkeletonLineIds={selectedSkeletonLineIds}
                onChangeSelectedSkeletonLineIds={setSelectedSkeletonLineIds}
                onBatchUpdatePlanePitch={handleBatchPlanePitch}
                onBatchClassifyEdges={handleBatchEdgeType}
                onBatchUpdateSkeletonType={handleBatchSkeletonLineType}
                onUndo={handleUndo}
                canUndo={canUndo}
                wallPlan={wallPlan}
                selectedWallFacetId={selectedWallFacetId}
                selectedWallFacetIds={selectedWallFacetIds}
                onSelectWallFacet={handleSelectWallFacet}
                onChangeSelectedWallFacetIds={setSelectedWallFacetIds}
                onOpenWallElevation={handleOpenWallElevation}
                onBuildWallFaces={handleBuildWallFaces}
                onBatchWallUpdate={handleBatchWallUpdate}
                onAddCourtyardHole={handleAddCourtyardHole}
                onRemoveCourtyardHole={handleRemoveCourtyardHole}
                onApplyEaveHeightToFace={handleApplyEaveHeightToFace}
                onApplyEaveHeightToLevel={handleApplyEaveHeightToLevel}
                eaveHeightConflicts={eaveHeightSolution.conflicts}
                flashingConflicts={flashingConflicts}
                pitchConflicts={pitchConflicts}
                recomputeSeq={recomputeSeq}
                isHostActive={isHostActive}
                isFacesDirty={isFacesDirty}
                presetPickState={presetPickState}
                onPickEdgeForPreset={handlePickEdgeForPreset}
                onCancelPresetPick={() => setPresetPickState(null)}
                buildProgress={pipelineBuildStatus}
                onCancelBuild={handleCancelPipelineBuild}
              />
          )}

          {activeTab === 'wall_plan' && (
            <div className="h-full overflow-y-auto px-1.5 pt-1.5">
              <WallPlanWorkspace
                key={wallViewKey}
                wallPlan={wallPlan}
                levels={levels}
                roofPlanes={planes}
                projectPlans={projectPlans}
                planUnderlay={planUnderlay}
                selectedWallFacetId={selectedWallFacetId}
                onSelectWallFacet={handleSelectWallFacet}
                onUpdateWallPlan={handleUpdateWallPlan}
                onUpdateWallFacet={handleUpdateWallFacet}
                onBatchUpdateFacets={handleBatchWallUpdate}
                wallFilterMode={wallFilterMode}
                onChangeWallFilterMode={setWallFilterMode}
                multiSelectedFacetIds={selectedWallFacetIds}
                onChangeMultiSelectedFacetIds={setSelectedWallFacetIds}
                onBuildRoofFromWalls={handleBuildRoofFromWallPlan}
                initialSubView={wallSubView}
                readOnly={isReadOnlyGeometry}
              />
            </div>
          )}

          {activeTab === 'view_3d' && (
            <ExactRoofing3DViewer
              outline={outline}
              skeleton={skeleton}
              planes={planes}
              levels={levels}
              assets={assets}
              pitchBreaks={pitchBreaks}
              wallPlan={wallPlan}
              selectedPlaneId={selectedPlaneId}
              onSelectPlane={handleSelectPlane}
              selectedWallFacetId={selectedWallFacetId}
              onSelectWallFacet={handleSelectWallFacet}
              wallFilterMode={wallFilterMode}
              onChangeWallFilterMode={setWallFilterMode}
              roofProfileName={project?.profile}
              coilColorName={project?.colorName}
              jobTitle={project?.title || project?.siteAddress}
              eaveHeightConflicts={eaveHeightSolution.conflicts}
              flashingConflicts={flashingConflicts}
              pitchConflicts={pitchConflicts}
              flashingAssignments={flashingAssignments}
              assignableLines={assignableLines}
              selectedFlashingLineId={activeFlashingLineId}
              onSelectFlashingLine={(lineId) => {
                if (!isReadOnlyGeometry && lineId) setActiveFlashingLineId(lineId);
              }}
              offcutPlan={layoutResult?.offcutPlan || null}
            />
          )}

          {activeTab === 'layout_results' && (
            installGateBlocked ? (
              <div className="h-full flex items-center justify-center p-4">
                <div className="bg-surface border border-warning/30 rounded-xl p-5 max-w-sm text-center space-y-3">
                  <Lock className="w-7 h-7 text-warning mx-auto" />
                  <div className="text-sm font-bold text-ink">Lock a measure before install</div>
                  <p className="text-xs text-muted">
                    Install packs, practical sheet lengths, and flashing sticks load only from a locked measured EnvelopeSnapshot.
                  </p>
                  <button
                    type="button"
                    onClick={() => handleSelectStage('measuring')}
                    className="w-full py-2 rounded-xl bg-cobalt hover:bg-cobalt-hover text-white text-xs font-bold cursor-pointer"
                  >
                    Go to Measure &amp; Lock
                  </button>
                </div>
              </div>
            ) : installLayout ? (
              <div className="h-full overflow-hidden">
                <OffcutLayoutVisualizer
                  layout={installLayout}
                  planes={installPlanes}
                  selectedPlaneId={selectedPlaneId}
                  startPlaneId={startPlaneId || installLayout?.startPlaneId || null}
                  onSetStartPlane={isReadOnlyGeometry ? undefined : handleSetStartPlane}
                  onSelectPlane={handleSelectPlane}
                  projectName={project?.title || 'Exact Roof Plan'}
                  siteAddress={project?.siteAddress}
                  roofProfileLabel={project?.profile}
                  coilColorLabel={project?.colorName}
                  windZoneLabel={project?.windZone}
                  onRegenerateLayout={isReadOnlyGeometry ? undefined : handleGenerateLayoutClick}
                  onOpenPlaneEditor={
                    isReadOnlyGeometry
                      ? undefined
                      : (plane) => {
                          const edge = levels
                            .flatMap((l) => l.outline.edges)
                            .find((e) => e.id === plane.eaveEdgeId);
                          if (edge) setSelectedEdgeForPlane(edge);
                        }
                  }
                  lifecycleStage={lifecycleStage}
                  measureLocked={measureLocked}
                  roofingPacks={activePackList}
                  installProgress={installProgress}
                  onUpdateInstallProgress={handleUpdateInstallProgress}
                  sheetOrderMode={sheetOrderMode}
                  onChangeSheetOrderMode={
                    measureLocked || lifecycleStage === 'installing'
                      ? undefined
                      : handleChangeSheetOrderMode
                  }
                  sheetOrderComparison={sheetOrderComparison}
                />
              </div>
            ) : layoutComputing ? (
              <div className="h-full flex items-center justify-center p-4">
                <div className="bg-surface border border-line rounded-xl p-5 max-w-sm text-center space-y-2.5">
                  <Loader2 className="w-7 h-7 text-cobalt mx-auto animate-spin" />
                  <div className="text-sm font-bold text-ink">Building sheet plan…</div>
                  <p className="text-xs text-muted">Calculating sheet cuts and offcut reuse for this roof.</p>
                </div>
              </div>
            ) : layoutError ? (
              <div className="h-full flex items-center justify-center p-4">
                <div className="bg-surface border border-danger/30 rounded-xl p-5 max-w-sm text-center space-y-2.5">
                  <AlertTriangle className="w-7 h-7 text-danger mx-auto" />
                  <div className="text-sm font-bold text-ink">Could not build sheet plan</div>
                  <p className="text-xs text-muted">{layoutError}</p>
                </div>
              </div>
            ) : (
              <div className="h-full flex items-center justify-center p-4">
                <div className="bg-surface border border-line rounded-xl p-5 max-w-sm text-center space-y-2.5">
                  <Package className="w-7 h-7 text-muted mx-auto" />
                  <div className="text-sm font-bold text-ink">No sheet packs computed yet</div>
                  <p className="text-xs text-muted">Define at least one roof face in Plan or Measure before opening install packs.</p>
                </div>
              </div>
            )
          )}

          {activeTab === 'roof_lay' && (
            <RoofLayScreen
              layout={layoutResult}
              planes={planes}
              siteOverride={siteOverride}
              profileKey={offcutProfileKeyForFamily(roofProfileFamily)}
              profile={activeRoofProfile}
              layoutComputing={layoutComputing}
              projectTitle={project?.title}
              siteAddress={project?.siteAddress}
              revisionUnknown={project?.layoutPlanRevisionStatus === 'revision unknown'}
              onApply={handleApplyRoofLay}
            />
          )}

          {activeTab === 'measure_check' && (
            <div className="h-full overflow-y-auto px-1.5 pt-1.5">
              <SiteMeasureCheckView
                project={project}
                planes={planes}
                layout={layoutResult}
                bom={roofBom}
                assignableLines={assignableLines}
                flashingAssignments={flashingAssignments}
                assets={assets}
                wallPlan={wallPlan}
                completenessReport={completenessReport}
                areaSanity={areaSanity}
                auditReport={deterministicAuditReport}
                auditComputing={auditComputing}
                measureLocked={measureLocked}
                sheetOrderMode={sheetOrderMode}
                onChangeSheetOrderMode={handleChangeSheetOrderMode}
                sheetOrderComparison={sheetOrderComparison}
                onSelectPlane={(planeId) => {
                  handleSelectPlane(planeId);
                  setIsInspectorOpen(true);
                }}
                onUpdatePlaneOrderedSheetLength={handleUpdatePlaneOrderedSheetLength}
                onOpenPlanTab={() => setActiveTab('canvas_plan')}
                onOpenPlaneEditor={(plane) => {
                  const edge = levels
                    .flatMap((l) => l.outline.edges)
                    .find((e) => e.id === plane.eaveEdgeId);
                  if (edge) setSelectedEdgeForPlane(edge);
                }}
                onSelectLineForFlashing={(lineId) => setActiveFlashingLineId(lineId)}
                onJumpToCompletenessIssue={handleJumpToCompletenessIssue}
                onApplyDeterministicPatches={handleApplyDeterministicPatches}
                onOpenOrderModal={() => {
                  setOrderModalTab('orders');
                  setIsOrderModalOpen(true);
                }}
                onRecalculateLayout={handleGenerateLayoutClick}
                onConfirmLockMeasure={handleRequestLockMeasure}
              />
            </div>
          )}

          {activeTab === 'flashing_workshop' && (
            <div className="h-full overflow-y-auto overscroll-contain px-1.5 pt-1.5">
              {lifecycleStage === 'installing' ? (
                installGateBlocked ? (
                  <div className="h-full flex items-center justify-center p-4">
                    <div className="bg-surface border border-warning/30 rounded-xl p-5 max-w-sm text-center space-y-3">
                      <Lock className="w-7 h-7 text-warning mx-auto" />
                      <div className="text-sm font-bold text-ink">Lock a measure before install</div>
                      <p className="text-xs text-ink-2">
                        Flashing stick counts and shop notes require a locked measured EnvelopeSnapshot.
                      </p>
                      <button
                        type="button"
                        onClick={() => handleSelectStage('measuring')}
                        className="w-full min-h-[44px] py-2 rounded-xl bg-cobalt hover:bg-cobalt-hover text-white text-xs font-bold cursor-pointer"
                      >
                        Go to Measure &amp; Lock
                      </button>
                    </div>
                  </div>
                ) : (
                  <ContractorFlashingGuide
                    project={project}
                    assignableLines={installAssignableLines}
                    assignments={installAssignments}
                    libraryProfiles={libraryProfiles}
                    bom={installBom}
                  />
                )
              ) : (
                <FlashingWorkshop
                  view={flashingWorkshopView}
                  onChangeView={setFlashingWorkshopView}
                  projects={projects.length > 0 ? projects : project ? [project] : []}
                  project={project}
                  activeMemberName={activeMemberName || 'Archtech team'}
                  roofAssignments={flashingAssignments}
                  initialProfileId={workshopInitialProfileId}
                  onUpdateProject={onUpdateProject}
                />
              )}
            </div>
          )}
        </main>

        {/* Contextual Mobile Tools Drawer (Quote & Measure — Demoted Walls, 3D, Cuts, Flashings, Undo, Presets) */}
        {isMobileToolsOpen && lifecycleStage !== 'installing' && (
          <div
            className="fixed inset-0 z-40 bg-ink/40 -[1px] flex flex-col justify-end"
            onClick={() => setIsMobileToolsOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="bg-surface border-t border-cobalt rounded-t-3xl p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] space-y-3 max-h-[78dvh] overflow-y-auto overscroll-contain animate-in slide-in-from-bottom-3"
            >
              <div className="w-10 h-1 bg-line-strong rounded-full mx-auto" />
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-ink">
                  Actions &amp; Tools
                </span>
                <button
                  type="button"
                  onClick={() => setIsMobileToolsOpen(false)}
                  className="min-h-[44px] min-w-[44px] px-3 text-xs font-bold text-ink-2 hover:text-ink cursor-pointer flex items-center justify-end"
                >
                  Done
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {!isReadOnlyGeometry && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsMobileToolsOpen(false);
                      handleBuildWallFaces();
                    }}
                    className="min-h-[44px] px-3 rounded-xl border bg-warning-tint border-warning/30 text-warning text-left flex items-center justify-between text-xs font-bold cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <Building2 className="w-4 h-4 text-warning shrink-0" />
                      <span>{wallPlan?.facets.length ? 'Refresh Walls' : 'Build Walls'}</span>
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setIsMobileToolsOpen(false);
                    handleOpenWallElevationVerb();
                  }}
                  className={`min-h-[44px] px-3 rounded-xl border text-left flex items-center justify-between text-xs font-bold cursor-pointer ${
                    activeTab === 'wall_plan'
                      ? 'bg-warning-tint border-warning/30 text-warning'
                      : 'bg-surface border-line text-ink'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <Sliders className="w-4 h-4 text-warning shrink-0" />
                    <span>Wall Elevation</span>
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsMobileToolsOpen(false);
                    setActiveTab('view_3d');
                  }}
                  className={`min-h-[44px] px-3 rounded-xl border text-left flex items-center justify-between text-xs font-bold cursor-pointer ${
                    activeTab === 'view_3d'
                      ? 'bg-cobalt-tint border-line-strong text-cobalt'
                      : 'bg-surface border-line text-ink'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <Box className="w-4 h-4 text-cobalt shrink-0" />
                    <span>Inspect 3D</span>
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsMobileToolsOpen(false);
                    handleGenerateLayoutClick();
                  }}
                  className={`min-h-[44px] px-3 rounded-xl border text-left flex items-center justify-between text-xs font-bold cursor-pointer ${
                    activeTab === 'layout_results'
                      ? 'bg-cobalt-tint border-line-strong text-cobalt'
                      : 'bg-surface border-line text-ink'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <Scissors className="w-4 h-4 text-cobalt shrink-0" />
                    <span>Sheet Cuts</span>
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsMobileToolsOpen(false);
                    setActiveTab('flashing_workshop');
                  }}
                  className={`min-h-[44px] px-3 rounded-xl border text-left flex items-center justify-between text-xs font-bold cursor-pointer ${
                    activeTab === 'flashing_workshop'
                      ? 'bg-cobalt-tint border-line-strong text-cobalt'
                      : 'bg-surface border-line text-ink'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <Ruler className="w-4 h-4 text-cobalt shrink-0" />
                    <span>Flashings</span>
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsMobileToolsOpen(false);
                    setActiveTab('roof_lay');
                  }}
                  className={`min-h-[44px] px-3 rounded-xl border text-left flex items-center justify-between text-xs font-bold cursor-pointer ${
                    activeTab === 'roof_lay'
                      ? 'bg-cobalt-tint border-line-strong text-cobalt'
                      : 'bg-surface border-line text-ink'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <ListOrdered className="w-4 h-4 text-cobalt shrink-0" />
                    <span>Roof lay</span>
                  </span>
                </button>
              </div>

              {!isReadOnlyGeometry && (
                <div className="space-y-2 pt-2 border-t border-line">
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setIsMobileToolsOpen(false);
                        handleRunTakeoffPlaybook();
                      }}
                      className="min-h-[44px] px-3 rounded-xl border bg-success-tint border-success/30 text-success text-left flex items-center gap-2 text-xs font-bold cursor-pointer"
                    >
                      <Play className="w-4 h-4 text-success shrink-0" />
                      <span>Run takeoff</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsMobileToolsOpen(false);
                        handleAssignStandardFlashings();
                      }}
                      className="min-h-[44px] px-3 rounded-xl border bg-warning-tint border-warning/30 text-warning text-left flex items-center gap-2 text-xs font-bold cursor-pointer"
                    >
                      <Ruler className="w-4 h-4 text-warning shrink-0" />
                      <span>Auto Flashings</span>
                    </button>
                  </div>

                  {!measureLocked && (
                    <div className="p-2.5 rounded-xl bg-surface border border-line space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-mono uppercase tracking-wider text-ink-2 font-bold">
                          Flashing Spec &amp; Rules
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setIsMobileToolsOpen(false);
                            setIsFlashingRulesModalOpen(true);
                          }}
                          className="min-h-[44px] md:min-h-[36px] px-2 text-[11px] font-bold text-cobalt hover:text-cobalt cursor-pointer"
                        >
                          Edit Rules
                        </button>
                      </div>
                      <div className="grid grid-cols-3 gap-1.5 text-[11px]">
                        <select
                          value={windZoneCode}
                          onChange={(e) => setWindZoneCode(e.target.value as WindZoneCode)}
                          className="min-h-[44px] bg-raised border border-line rounded-lg px-2 text-ink font-bold"
                          aria-label="Wind Zone"
                        >
                          {(['L', 'M', 'H', 'VH', 'EH'] as const).map((wz) => (
                            <option key={wz} value={wz}>Wind {wz}</option>
                          ))}
                        </select>
                        <select
                          value={roofProfileFamily}
                          onChange={(e) =>
                            setRoofProfileFamily(e.target.value as Exclude<RoofProfileFamily, '*'>)
                          }
                          className="min-h-[44px] bg-raised border border-line rounded-lg px-2 text-ink font-bold"
                          aria-label="Profile Family"
                        >
                          <option value="corrugate">Corrugate</option>
                          <option value="trapezoidal">Trapezoid</option>
                          <option value="standing_seam">Stand Seam</option>
                        </select>
                        <select
                          value={ventedRidge}
                          onChange={(e) => setVentedRidge(e.target.value as VentedRidgeOption)}
                          className="min-h-[44px] bg-raised border border-line rounded-lg px-2 text-ink font-bold"
                          aria-label="Vented Ridge"
                        >
                          <option value="none">Std Ridge</option>
                          <option value="RV10P">RV10P Vent</option>
                        </select>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setIsMobileToolsOpen(false);
                        setIsPlanTriageOpen(true);
                      }}
                      className="min-h-[44px] px-2 rounded-xl bg-cobalt-tint border border-line-strong text-cobalt text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5 shrink-0" />
                      <span>Plan Triage</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsMobileToolsOpen(false);
                        setIsAerialModalOpen(true);
                      }}
                      className="min-h-[44px] px-2 rounded-xl bg-cobalt-tint border border-line-strong text-cobalt text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Compass className="w-3.5 h-3.5 shrink-0" />
                      <span>Aerial</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsMobileToolsOpen(false);
                        setActiveTab('canvas_plan');
                        setOpenPlanModalSignal((s) => s + 1);
                      }}
                      className="min-h-[44px] px-2 rounded-xl bg-warning-tint border border-warning/30 text-warning text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <FileImage className="w-3.5 h-3.5 shrink-0" />
                      <span>2-Pt Plan</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsMobileToolsOpen(false);
                        setIsImportModalOpen(true);
                      }}
                      className="min-h-[44px] px-2 rounded-xl bg-surface border border-line text-cobalt text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5 shrink-0" />
                      <span>Import</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        handleStartBlank();
                        setIsMobileToolsOpen(false);
                      }}
                      className="min-h-[44px] px-2 rounded-xl bg-surface border border-line text-success text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5 shrink-0" />
                      <span>Blank</span>
                    </button>
                  </div>

                  {canUndo && (
                    <button
                      type="button"
                      onClick={() => {
                        handleUndo();
                        setIsMobileToolsOpen(false);
                      }}
                      className="w-full min-h-[44px] px-3.5 rounded-xl bg-surface border border-warning/30 text-left flex items-center justify-between text-xs font-bold text-warning cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <Undo2 className="w-4 h-4" />
                        <span>Undo Last Edit</span>
                      </span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Read-Only Field Views Sheet (Install Mode Only — Zero Modeller Tools) */}
        {isInstallViewsOpen && lifecycleStage === 'installing' && (
          <div
            className="fixed inset-0 z-40 bg-ink/40 -[1px] flex flex-col justify-end"
            onClick={() => setIsInstallViewsOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="bg-surface border-t border-cobalt rounded-t-3xl p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] space-y-2.5 overscroll-contain animate-in slide-in-from-bottom-3"
            >
              <div className="w-10 h-1 bg-line-strong rounded-full mx-auto" />
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-success">
                  Read-Only Field References
                </span>
                <button
                  type="button"
                  onClick={() => setIsInstallViewsOpen(false)}
                  className="min-h-[44px] min-w-[44px] px-3 text-xs font-bold text-ink-2 hover:text-ink cursor-pointer flex items-center justify-end"
                >
                  Done
                </button>
              </div>
              <div className="grid grid-cols-1 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsInstallViewsOpen(false);
                    setActiveTab('canvas_plan');
                  }}
                  className={`w-full min-h-[44px] px-3.5 rounded-xl border text-left flex items-center justify-between text-xs font-bold cursor-pointer ${
                    activeTab === 'canvas_plan'
                      ? 'bg-cobalt-tint border-line-strong text-cobalt'
                      : 'bg-surface border-line text-ink'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Compass className="w-4 h-4 text-cobalt" />
                    <span>Roof Plan (Read-Only)</span>
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsInstallViewsOpen(false);
                    setActiveTab('view_3d');
                  }}
                  className={`w-full min-h-[44px] px-3.5 rounded-xl border text-left flex items-center justify-between text-xs font-bold cursor-pointer ${
                    activeTab === 'view_3d'
                      ? 'bg-cobalt-tint border-line-strong text-cobalt'
                      : 'bg-surface border-line text-ink'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Box className="w-4 h-4 text-cobalt" />
                    <span>3D View (Read-Only)</span>
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsInstallViewsOpen(false);
                    setActiveTab('roof_lay');
                  }}
                  className={`w-full min-h-[44px] px-3.5 rounded-xl border text-left flex items-center justify-between text-xs font-bold cursor-pointer ${
                    activeTab === 'roof_lay'
                      ? 'bg-cobalt-tint border-line-strong text-cobalt'
                      : 'bg-surface border-line text-ink'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <ListOrdered className="w-4 h-4 text-cobalt" />
                    <span>Roof Lay (Site)</span>
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsInstallViewsOpen(false);
                    setIsInspectorOpen((v) => !v);
                  }}
                  className={`w-full min-h-[44px] px-3.5 rounded-xl border text-left flex items-center justify-between text-xs font-bold cursor-pointer ${
                    isInspectorOpen
                      ? 'bg-cobalt-tint border-line-strong text-cobalt'
                      : 'bg-surface border-line text-ink'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Sliders className="w-4 h-4 text-cobalt" />
                    <span>{selectedPlane ? `Face ${selectedPlane.code} Spec` : 'Job Spec & Sheet Schedule'}</span>
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Dedicated Stage Bottom Bar (Only in Standalone / Fullscreen; embedded uses JobRail bottom bar) */}
        {(!embedded || isFullscreen) && (
        <nav
          aria-label="ApexMap Stage Navigation"
          className={`shrink-0 bg-surface border-t border-line px-2 pt-1.5 pb-[max(6px,env(safe-area-inset-bottom))] grid gap-1.5 z-30 ${
            lifecycleStage === 'measuring' ? 'grid-cols-4' : 'grid-cols-3'
          }`}
        >
          {lifecycleStage === 'installing' ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setIsInstallViewsOpen(false);
                  setActiveTab('layout_results');
                }}
                className={`min-h-[48px] flex items-center justify-center gap-1.5 py-1 px-2 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                  activeTab === 'layout_results'
                    ? 'bg-success-tint text-success border border-success/30'
                    : 'text-ink-2 hover:text-ink'
                }`}
              >
                <Package className="w-4 h-4 shrink-0" />
                <span>Packs</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsInstallViewsOpen(false);
                  setActiveTab('flashing_workshop');
                }}
                className={`min-h-[48px] flex items-center justify-center gap-1.5 py-1 px-2 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                  activeTab === 'flashing_workshop'
                    ? 'bg-cobalt-tint text-cobalt border border-line-strong'
                    : 'text-ink-2 hover:text-ink'
                }`}
              >
                <Ruler className="w-4 h-4 shrink-0" />
                <span>Flashings</span>
              </button>

              <button
                type="button"
                onClick={() => setIsInstallViewsOpen((v) => !v)}
                className={`min-h-[48px] flex items-center justify-center gap-1.5 py-1 px-2 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                  isInstallViewsOpen ||
                  activeTab === 'canvas_plan' ||
                  activeTab === 'view_3d' ||
                  isInspectorOpen
                    ? 'bg-cobalt-tint text-cobalt border border-line-strong'
                    : 'text-ink-2 hover:text-ink'
                }`}
              >
                <Compass className="w-4 h-4 shrink-0" />
                <span>Views · Spec</span>
              </button>
            </>
          ) : lifecycleStage === 'measuring' ? (
            <>
              <button
                type="button"
                onClick={() => setActiveTab('measure_check')}
                className={`min-h-[48px] flex flex-col items-center justify-center py-1 rounded-xl text-[11px] font-semibold transition-all cursor-pointer relative ${
                  activeTab === 'measure_check'
                    ? 'bg-success-tint text-success border border-success/30'
                    : 'text-ink-2 hover:text-ink'
                }`}
              >
                <ClipboardCheck className="w-4 h-4 mb-0.5" />
                <span>
                  Checklist{completenessReport.blockersCount > 0 ? ` (${completenessReport.blockersCount})` : ''}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('canvas_plan')}
                className={`min-h-[48px] flex flex-col items-center justify-center py-1 rounded-xl text-[11px] font-semibold transition-all cursor-pointer ${
                  activeTab === 'canvas_plan'
                    ? 'bg-cobalt-tint text-ink border border-line-strong'
                    : 'text-ink-2 hover:text-ink'
                }`}
              >
                <Compass className="w-4 h-4 mb-0.5" />
                <span>Plan</span>
              </button>

              <button
                type="button"
                onClick={() => setIsMobileToolsOpen((v) => !v)}
                className={`min-h-[48px] flex flex-col items-center justify-center py-1 rounded-xl text-[11px] font-semibold transition-all cursor-pointer ${
                  isMobileToolsOpen ||
                  activeTab === 'wall_plan' ||
                  activeTab === 'view_3d' ||
                  activeTab === 'layout_results' ||
                  activeTab === 'flashing_workshop'
                    ? 'bg-cobalt-tint text-cobalt border border-line-strong'
                    : 'text-ink-2 hover:text-ink'
                }`}
              >
                <LayoutTemplate className="w-4 h-4 mb-0.5" />
                <span>Tools</span>
              </button>

              <button
                type="button"
                onClick={() => setIsInspectorOpen(!isInspectorOpen)}
                className={`min-h-[48px] flex flex-col items-center justify-center py-1 rounded-xl text-[11px] font-semibold transition-all cursor-pointer ${
                  isInspectorOpen
                    ? 'bg-cobalt-tint text-ink border border-line-strong'
                    : 'text-ink-2 hover:text-ink'
                }`}
              >
                <Sliders className="w-4 h-4 mb-0.5" />
                <span className="truncate max-w-[64px]">
                  {selectedPlane ? `Face ${selectedPlane.code}` : 'Inspect'}
                </span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setActiveTab('canvas_plan')}
                className={`min-h-[48px] flex items-center justify-center gap-1.5 py-1 px-2 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                  activeTab === 'canvas_plan'
                    ? 'bg-cobalt-tint text-ink border border-line-strong'
                    : 'text-ink hover:text-ink bg-surface border border-line'
                }`}
              >
                <Compass className="w-4 h-4 shrink-0" />
                <span>{activeTab === 'canvas_plan' ? 'Plan' : '← Plan'}</span>
              </button>

              <button
                type="button"
                onClick={() => setIsMobileToolsOpen((v) => !v)}
                className={`min-h-[48px] flex items-center justify-center gap-1.5 py-1 px-2 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                  isMobileToolsOpen ||
                  activeTab === 'wall_plan' ||
                  activeTab === 'view_3d' ||
                  activeTab === 'layout_results' ||
                  activeTab === 'flashing_workshop'
                    ? 'bg-cobalt-tint text-cobalt border border-line-strong'
                    : 'text-ink-2 hover:text-ink'
                }`}
              >
                <LayoutTemplate className="w-4 h-4 shrink-0" />
                <span>Tools</span>
              </button>

              <button
                type="button"
                onClick={() => setIsInspectorOpen(!isInspectorOpen)}
                className={`min-h-[48px] flex items-center justify-center gap-1.5 py-1 px-2 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                  isInspectorOpen
                    ? 'bg-cobalt-tint text-ink border border-line-strong'
                    : 'text-ink-2 hover:text-ink'
                }`}
              >
                <Sliders className="w-4 h-4 shrink-0" />
                <span className="truncate max-w-[70px]">
                  {selectedPlane ? `Face ${selectedPlane.code}` : 'Inspect'}
                </span>
              </button>
            </>
          )}
        </nav>
        )}

        {/* Slide-Up Mobile Inspector Bottom Sheet */}
        <ExactRoofingInspectorDrawer
          isOpen={isInspectorOpen}
          onClose={() => setIsInspectorOpen(false)}
          lifecycleStage={lifecycleStage}
          readOnlyGeometry={isReadOnlyGeometry}
          selectedPlane={selectedPlane}
          selectedAsset={selectedAsset}
          selectedPitchBreak={selectedPitchBreak}
          outline={outline}
          skeleton={skeleton}
          levels={levels}
          activeLevelId={activeLevelId}
          onSelectLevel={handleSelectLevel}
          onAddLevel={handleAddLevel}
          onUpdateLevelHeight={handleUpdateLevelHeight}
          onDeleteLevel={handleDeleteLevel}
          planes={planes}
          assets={assets}
          pitchBreaks={pitchBreaks}
          layout={layoutResult}
          startPlaneId={startPlaneId || layoutResult?.startPlaneId || null}
          onToggleEdgeGable={handleToggleEdgeGable}
          onSetEdgeMode={handleSetEdgeMode}
          onUpdatePlaneEaveHeight={handleUpdatePlaneEaveHeight}
          onUpdateEdgeEaveHeight={handleUpdateEdgeEaveHeight}
          onApplyEaveHeightToFace={handleApplyEaveHeightToFace}
          onApplyEaveHeightToLevel={handleApplyEaveHeightToLevel}
          eaveHeightConflicts={eaveHeightSolution.conflicts}
          flashingConflicts={flashingConflicts}
          pitchConflicts={pitchConflicts}
          recomputeSeq={recomputeSeq}
          onDismissFlashingConflict={handleDismissFlashingConflict}
          onKeepFlashingConflictOverride={handleKeepFlashingConflictOverride}
          onRebuildFlashingFromRule={handleRebuildFlashingFromRule}
          onUpdateEdgeLength={handleUpdateEdgeLength}
          onUpdateEdgeWall={handleUpdateEdgeWall}
          onApplyRoofStylePreset={handleApplyRoofStylePreset}
          isFacesDirty={isFacesDirty}
          onSetStartPlane={handleSetStartPlane}
          onUpdatePlanePitch={handleUpdatePlanePitch}
          onUpdatePlaneDirection={handleUpdatePlaneDirection}
          onUpdatePlaneOrderedSheetLength={handleUpdatePlaneOrderedSheetLength}
          onSelectPlane={handleSelectPlane}
          onSelectAsset={handleSelectAsset}
          onUpdateAsset={handleUpdateAsset}
          onDeleteAsset={handleDeleteAsset}
          onSelectPitchBreak={handleSelectPitchBreak}
          onUpdatePitchBreak={handleUpdatePitchBreak}
          onDeletePitchBreak={handleDeletePitchBreak}
          onOpenCutList={() => setActiveTab('layout_results')}
          onOpenAiCopilot={() => setIsAiCopilotOpen(true)}
          assignableLines={assignableLines}
          flashingAssignments={flashingAssignments}
          onSelectLineForFlashing={(lineId) => setActiveFlashingLineId(lineId)}
          onOpenOrderModal={() => setIsOrderModalOpen(true)}
          wallPlan={wallPlan}
          selectedWallFacetId={selectedWallFacetId}
          onSelectWallFacet={handleSelectWallFacet}
          onOpenWallElevation={handleOpenWallElevation}
          onUpdateWallFacet={handleUpdateWallFacet}
          onBuildWallFaces={handleBuildWallFaces}
          wallFilterMode={wallFilterMode}
          onChangeWallFilterMode={setWallFilterMode}
          completenessReport={completenessReport}
          onJumpToCompletenessIssue={handleJumpToCompletenessIssue}
          selectedPlaneIds={selectedPlaneIds}
          onChangeSelectedPlaneIds={setSelectedPlaneIds}
          selectedEdgeIds={selectedEdgeIds}
          onChangeSelectedEdgeIds={setSelectedEdgeIds}
          selectedSkeletonLineIds={selectedSkeletonLineIds}
          onChangeSelectedSkeletonLineIds={setSelectedSkeletonLineIds}
          selectedWallFacetIds={selectedWallFacetIds}
          onChangeSelectedWallFacetIds={setSelectedWallFacetIds}
          onBatchPlanePitch={handleBatchPlanePitch}
          onBatchPlaneDirection={handleBatchPlaneDirection}
          onBatchPlaneOrderedSheetLength={handleBatchPlaneOrderedSheetLength}
          onBatchPlaneEaveHeight={handleBatchPlaneEaveHeight}
          onBatchEdgeType={handleBatchEdgeType}
          onBatchEdgeWall={handleBatchEdgeWall}
          onBatchEdgeHeight={handleBatchEdgeHeight}
          onBatchSkeletonLineType={handleBatchSkeletonLineType}
          onBatchWallUpdate={handleBatchWallUpdate}
          onDeletePlane={(planeId) => handleDeletePlanes([planeId])}
          onDeletePlanes={handleDeletePlanes}
          onBuildFacesFromClassification={handleBuildFacesFromClassification}
          onUndo={handleUndo}
          canUndo={canUndo}
          windZoneCode={windZoneCode}
          roofProfileFamily={roofProfileFamily}
          ventedRidge={ventedRidge}
          flashingRuleSet={effectiveRuleSet}
          staleFlashingReport={staleFlashingReport}
          onSyncStaleFlashings={handleSyncStaleFlashings}
          onChangeWindZoneCode={setWindZoneCode}
          onChangeRoofProfileFamily={setRoofProfileFamily}
          onChangeVentedRidge={setVentedRidge}
          onOpenFlashingRules={() => setIsFlashingRulesModalOpen(true)}
        />

        {/* Modals */}
        <DefinePlaneModal
          edge={selectedEdgeForPlane}
          outlineEdges={
            selectedEdgeForPlane ? findLevelForEdge(selectedEdgeForPlane.id).outline.edges : undefined
          }
          existingPlane={
            selectedEdgeForPlane
              ? planes.find((p) => p.eaveEdgeId === selectedEdgeForPlane.id) || null
              : null
          }
          existingPlanes={planes}
          selectedEdgeIds={selectedEdgeIds}
          isOpen={!!selectedEdgeForPlane}
          onClose={() => setSelectedEdgeForPlane(null)}
          onClassifyEdge={handleClassifyEdge}
          onBatchClassifyEdges={handleBatchEdgeType}
          onBatchUpdateEdges={handleBatchDefineEdges}
          onSavePlane={handleSavePlane}
          onAssignFlashing={(edge) => setActiveFlashingLineId(edge.id)}
        />

        <ImportOutlineModal
          isOpen={isImportModalOpen}
          onClose={() => setIsImportModalOpen(false)}
          onImportOutline={handleImportOutline}
        />

        <PlanTriageModal
          isOpen={isPlanTriageOpen}
          onClose={() => setIsPlanTriageOpen(false)}
          project={project}
          onConfirmImport={(imported, intent, opts) =>
            handleConfirmPlanTriageImport(imported, intent, opts)
          }
        />

        <LinzAerialModal
          isOpen={isAerialModalOpen}
          onClose={() => setIsAerialModalOpen(false)}
          project={project}
          actorId={supabaseUser?.id || profile?.id}
          actorName={profile?.full_name || activeMemberName}
          onCacheProjectGeocode={(geocode) => {
            if (project && onUpdateProject) {
              onUpdateProject({
                ...project,
                aerialGeocode: geocode
              });
            }
          }}
          onConfirmImport={(imported, intent, opts) =>
            handleConfirmAerialImport(imported, intent, opts)
          }
        />

        {renderPlanOverwriteGuardModal()}

        <RoofingAiCopilotModal
          isOpen={isAiCopilotOpen}
          onClose={() => setIsAiCopilotOpen(false)}
          outline={outline}
          skeleton={skeleton}
          planes={planes}
          layout={layoutResult}
          onApplyGeneratedRoof={handleApplyAiRoof}
          onUndoAppliedRoof={handleUndo}
          projectTitle={project?.title || 'Profiled Metal Roof'}
        />

        <ExactRoofingAiDrawer
          isOpen={isAiDrawerOpen}
          onClose={() => setIsAiDrawerOpen(false)}
          lifecycleStage={lifecycleStage}
          measureLocked={measureLocked}
          projectTitle={project?.title || 'Profiled Metal Roof'}
          profileName={project?.profile}
          windZone={project?.windZone}
          planes={planes}
          levels={levels}
          selectedPlane={selectedPlane}
          assets={assets}
          pitchBreaks={pitchBreaks}
          sheetSpec={sheetSpec}
          assignableLines={assignableLines}
          flashingAssignments={flashingAssignments}
          flashingCount={flashingAssignments.length}
          unassignedLineCount={unassignedLineCount}
          layout={layoutResult}
          roofingPacks={roofingPacks}
          completedPlaneIds={installProgress.completedPlaneIds}
          wallPlan={wallPlan}
          completenessReport={completenessReport}
          orderPack={liveOrderPack}
          onApplyScannedRoof={handleApplyAiRoof}
          onApplyDeterministicPatches={handleApplyDeterministicPatches}
          onUndoAiChange={handleUndo}
          onJumpToCompletenessIssue={handleJumpToCompletenessIssue}
          onOpenWallPlan={() => {
            setWallSubView('plan');
            setActiveTab('wall_plan');
          }}
          onExecuteAction={handleExecuteAiAction}
          onOpenFullCopilot={() => setIsAiCopilotOpen(true)}
        />

        <FlashingAssignmentModal
          isOpen={!!activeFlashingLine}
          line={activeFlashingLine}
          existingAssignment={flashingAssignments.find(
            (a) => a.lineId === activeFlashingLine?.lineId
          )}
          libraryProfiles={libraryProfiles}
          project={project}
          flashingRuleSet={effectiveRuleSet}
          flashingRuleContext={flashingRuleContext}
          onClose={() => setActiveFlashingLineId(null)}
          onOpenDrawingSuite={(line, seedProfileId = null) => {
            setActiveFlashingLineId(null);
            setDrawingSuiteSession({
              line,
              seedProfileId,
              key: Date.now()
            });
          }}
          onSaveAssignment={handleSaveFlashingAssignment}
          onRemoveAssignment={handleRemoveFlashingAssignment}
        />

        <ExactRoofingOrderModal
          isOpen={isOrderModalOpen}
          onClose={() => {
            setIsOrderModalOpen(false);
            setOrderModalTab(undefined);
          }}
          project={project}
          quotes={projectScopedQuotes}
          activeQuote={activeQuote}
          lifecycleStage={lifecycleStage}
          measureLocked={measureLocked}
          activeMemberName={activeMemberName}
          assignableLines={isUsingFrozenMeasured ? installAssignableLines : assignableLines}
          assignments={isUsingFrozenMeasured ? installAssignments : flashingAssignments}
          libraryProfiles={libraryProfiles}
          layout={isUsingFrozenMeasured ? installLayout : layoutResult}
          bom={isUsingFrozenMeasured ? installBom : roofBom}
          packs={activePackList}
          planes={isUsingFrozenMeasured ? installPlanes : planes}
          levels={isUsingFrozenMeasured ? installLevels : levels}
          assets={isUsingFrozenMeasured ? installAssets : assets}
          wallPlan={isUsingFrozenMeasured ? installWallPlan : wallPlan}
          completenessReport={completenessReport}
          areaSanity={areaSanity}
          orderPack={
            installGateBlocked
              ? null
              : isUsingFrozenMeasured
              ? installOrderPack
              : liveOrderPack
          }
          flashingRuleSet={effectiveRuleSet}
          flashingRuleContext={flashingRuleContext}
          staleFlashingReport={staleFlashingReport}
          onSyncStaleFlashings={handleSyncStaleFlashings}
          sheetOrderMode={sheetOrderMode}
          onChangeSheetOrderMode={
            measureLocked || lifecycleStage === 'installing'
              ? undefined
              : handleChangeSheetOrderMode
          }
          sheetOrderComparison={sheetOrderComparison}
          initialModalTab={orderModalTab}
          onSelectLineToAssign={(line) => {
            if (!isReadOnlyGeometry) setActiveFlashingLineId(line.lineId);
          }}
          onRemoveAssignment={handleRemoveFlashingAssignment}
          onMarkOrdered={({ workshop, crm }) => {
            setFlashingAssignments((prev) =>
              prev.map((a) => ({
                ...a,
                orderedToWorkshop: workshop ? true : a.orderedToWorkshop,
                orderedToCrm: crm ? true : a.orderedToCrm
              }))
            );
          }}
          onUpdateProject={onUpdateProject}
          onPushBomToQuote={onPushBomToQuote ? handlePushOrderModalToQuote : undefined}
          onOpenFlashingOrders={() => {
            setIsOrderModalOpen(false);
            setFlashingWorkshopView('orders');
            setActiveTab('flashing_workshop');
            onOpenFlashingOrders?.();
          }}
        />

        {drawingSuiteSession && (
          <FlashingDesigner
            key={drawingSuiteSession.key}
            project={designerProject}
            activeMemberName={activeMemberName}
            initialProfileId={drawingSuiteSession.seedProfileId}
            onUpdateProject={(updated) => {
              if (project && onUpdateProject) {
                onUpdateProject(updated);
              }
            }}
            onSaveToLibrary={(prof) => {
              const res = saveProfileToSharedFlashingLibrary(prof);
              setLibraryVersion((v) => v + 1);
              return res === 'storage-error' ? 'storage-error' : 'saved';
            }}
            assignmentContext={{
              lineLabel: drawingSuiteSession.line.label,
              flashingKindLabel: getFlashingKindDisplayLabel(
                drawingSuiteSession.line.flashingKind
              ),
              trueSlopeLengthM: drawingSuiteSession.line.trueSlopeLengthM,
              defaultCategory: drawingSuiteSession.line.suggestedCategory,
              defaultName: `${drawingSuiteSession.line.label} Flashing`
            }}
            onAssignProfile={handleAssignFromDrawingSuite}
            onClose={() => setDrawingSuiteSession(null)}
          />
        )}

        {lifecycleStage !== 'installing' && !measureLocked && (
          <FlashingRulesModal
            isOpen={isFlashingRulesModalOpen}
            ruleSet={ruleSet}
            readOnly={isReadOnlyGeometry}
            onClose={() => setIsFlashingRulesModalOpen(false)}
            onSaveRuleSet={(next) => {
              const saved = saveFlashingRuleSet(next);
              setRuleSet(saved);
              triggerNotice(`✓ Saved ${saved.rules.length} flashing rules (v${saved.version})`);
            }}
            onResetSeeds={() => {
              const reset = resetFlashingRuleSetToSeeds();
              setRuleSet(reset);
              triggerNotice('Restored default flashing seed rules');
              return reset;
            }}
            onReapplyFlashings={(next) => handleAssignStandardFlashings(next)}
          />
        )}
      </div>
    );
  }

  // ============================================================================
  // DESKTOP / LARGE TABLET CAD WORKSPACE
  // ============================================================================
  const desktopRootClass = isFullscreen
    ? 'fixed inset-0 z-[75] h-[100dvh] w-full bg-paper p-2 flex flex-col gap-2 font-sans select-none overflow-hidden text-ink'
    : embedded
    ? 'w-full h-full min-h-0 flex flex-col font-sans select-none overflow-hidden bg-paper text-ink'
    : 'w-full flex-1 min-h-0 h-full flex flex-col font-sans select-none overflow-hidden bg-paper text-ink';

  const isMeasureSplitDesktop =
    lifecycleStage === 'measuring' && (embedded || activeTab === 'measure_check') && !isMeasureExpanded;
  const isCanvasHeroMode =
    activeTab === 'canvas_plan' || activeTab === 'view_3d' || isMeasureSplitDesktop;

  const missingStructuralFlashings = assignableLines.filter(
    (l) => l.flashingKind !== 'eave' && !flashingAssignments.some((a) => a.lineId === l.lineId)
  );
  const totalMultiSelectCount =
    selectedPlaneIds.length +
    selectedEdgeIds.length +
    selectedSkeletonLineIds.length +
    selectedWallFacetIds.length;
  const hasAnySelection =
    totalMultiSelectCount > 0 ||
    Boolean(selectedPlaneId || selectedAssetId || selectedPitchBreakId || selectedWallFacetId);

  const selectedWallFacetObj =
    wallPlan?.facets.find((f) => f.id === selectedWallFacetId) || null;
  const selectionSummaryLabel =
    totalMultiSelectCount > 0
      ? `${totalMultiSelectCount} selected`
      : selectedPlane
      ? `Area ${selectedPlane.code} (${selectedPlane.pitchDeg} °)`
      : selectedWallFacetObj
      ? `Wall ${selectedWallFacetObj.code}`
      : selectedAsset
      ? selectedAsset.label || selectedAsset.type
      : selectedPitchBreak
      ? 'Pitch break'
      : 'No selection';

  const desktopInspectorProps = {
    lifecycleStage,
    readOnlyGeometry: isReadOnlyGeometry,
    selectedPlane,
    selectedAsset,
    selectedPitchBreak,
    outline,
    skeleton,
    levels,
    activeLevelId,
    onSelectLevel: handleSelectLevel,
    onAddLevel: handleAddLevel,
    onUpdateLevelHeight: handleUpdateLevelHeight,
    onDeleteLevel: handleDeleteLevel,
    planes,
    assets,
    pitchBreaks,
    layout: layoutResult,
    startPlaneId: startPlaneId || layoutResult?.startPlaneId || null,
    onToggleEdgeGable: handleToggleEdgeGable,
    onSetEdgeMode: handleSetEdgeMode,
    onUpdatePlaneEaveHeight: handleUpdatePlaneEaveHeight,
    onUpdateEdgeEaveHeight: handleUpdateEdgeEaveHeight,
    onApplyEaveHeightToFace: handleApplyEaveHeightToFace,
    onApplyEaveHeightToLevel: handleApplyEaveHeightToLevel,
    eaveHeightConflicts: eaveHeightSolution.conflicts,
    flashingConflicts,
    pitchConflicts,
    recomputeSeq,
    onDismissFlashingConflict: handleDismissFlashingConflict,
    onKeepFlashingConflictOverride: handleKeepFlashingConflictOverride,
    onRebuildFlashingFromRule: handleRebuildFlashingFromRule,
    onUpdateEdgeLength: handleUpdateEdgeLength,
    onUpdateEdgeWall: handleUpdateEdgeWall,
    onApplyRoofStylePreset: handleApplyRoofStylePreset,
    isFacesDirty,
    onSetStartPlane: handleSetStartPlane,
    onUpdatePlanePitch: handleUpdatePlanePitch,
    onUpdatePlaneDirection: handleUpdatePlaneDirection,
    onUpdatePlaneOrderedSheetLength: handleUpdatePlaneOrderedSheetLength,
    onSelectPlane: handleSelectPlane,
    onSelectAsset: handleSelectAsset,
    onUpdateAsset: handleUpdateAsset,
    onDeleteAsset: handleDeleteAsset,
    onSelectPitchBreak: handleSelectPitchBreak,
    onUpdatePitchBreak: handleUpdatePitchBreak,
    onDeletePitchBreak: handleDeletePitchBreak,
    onOpenCutList: () => setActiveTab('layout_results'),
    onOpenAiCopilot: () => setIsAiCopilotOpen(true),
    assignableLines,
    flashingAssignments,
    onSelectLineForFlashing: (lineId: string) => setActiveFlashingLineId(lineId),
    onOpenOrderModal: () => setIsOrderModalOpen(true),
    wallPlan,
    selectedWallFacetId,
    onSelectWallFacet: handleSelectWallFacet,
    onOpenWallElevation: handleOpenWallElevation,
    onUpdateWallFacet: handleUpdateWallFacet,
    onBuildWallFaces: handleBuildWallFaces,
    wallFilterMode,
    onChangeWallFilterMode: setWallFilterMode,
    completenessReport,
    onJumpToCompletenessIssue: handleJumpToCompletenessIssue,
    selectedPlaneIds,
    onChangeSelectedPlaneIds: setSelectedPlaneIds,
    selectedEdgeIds,
    onChangeSelectedEdgeIds: setSelectedEdgeIds,
    selectedSkeletonLineIds,
    onChangeSelectedSkeletonLineIds: setSelectedSkeletonLineIds,
    selectedWallFacetIds,
    onChangeSelectedWallFacetIds: setSelectedWallFacetIds,
    onBatchPlanePitch: handleBatchPlanePitch,
    onBatchPlaneDirection: handleBatchPlaneDirection,
    onBatchPlaneOrderedSheetLength: handleBatchPlaneOrderedSheetLength,
    onBatchPlaneEaveHeight: handleBatchPlaneEaveHeight,
    onBatchEdgeType: handleBatchEdgeType,
    onBatchEdgeWall: handleBatchEdgeWall,
    onBatchEdgeHeight: handleBatchEdgeHeight,
    onBatchSkeletonLineType: handleBatchSkeletonLineType,
    onBatchWallUpdate: handleBatchWallUpdate,
    onDeletePlane: (planeId: string) => handleDeletePlanes([planeId]),
    onDeletePlanes: handleDeletePlanes,
    onBuildFacesFromClassification: handleBuildFacesFromClassification,
    onUndo: handleUndo,
    canUndo,
    windZoneCode,
    roofProfileFamily,
    ventedRidge,
    flashingRuleSet: effectiveRuleSet,
    staleFlashingReport,
    onSyncStaleFlashings: handleSyncStaleFlashings,
    onChangeWindZoneCode: setWindZoneCode,
    onChangeRoofProfileFamily: setRoofProfileFamily,
    onChangeVentedRidge: setVentedRidge,
    onOpenFlashingRules: () => setIsFlashingRulesModalOpen(true)
  };

  const renderPlanCanvas = () => (
    <div className="flex-1 min-h-0 min-w-0 flex flex-col">
      {renderAerialSeedStatusBar()}
      <div className="flex-1 min-h-0 min-w-0 flex flex-col">
        <ExactRoofingCanvas
      theme="paper"
      outline={outline}
      skeleton={skeleton}
      planes={planes}
      levels={levels}
      activeLevelId={activeLevelId}
      onSelectLevel={handleSelectLevel}
      onAddLevel={handleAddLevel}
      onUpdateEdgeEaveHeight={handleUpdateEdgeEaveHeight}
      onUpdateEdgeWall={handleUpdateEdgeWall}
      onSetEdgeMode={handleSetEdgeMode}
      selectedPlaneId={selectedPlaneId}
      layout={layoutResult || undefined}
      startPlaneId={startPlaneId || layoutResult?.startPlaneId || null}
      assets={assets}
      pitchBreaks={pitchBreaks}
      selectedAssetId={selectedAssetId}
      selectedPitchBreakId={selectedPitchBreakId}
      onSetStartPlane={handleSetStartPlane}
      onSelectPlane={handleSelectPlane}
      onUpdatePlaneOrderedSheetLength={handleUpdatePlaneOrderedSheetLength}
      onUpdateOutline={handleUpdateOutline}
      onUpdateSkeleton={handleUpdateSkeleton}
      onSelectEdgeToDefine={(edge) => setSelectedEdgeForPlane(edge)}
      onDeletePlane={(planeId) => handleDeletePlanes([planeId])}
      onDeletePlanes={handleDeletePlanes}
      onBuildFacesFromClassification={handleBuildFacesFromClassification}
      onRunSkeletonKey={handleRunAutoLines}
      onClearToBlank={handleStartBlank}
      onToggleJunctionGable={handleToggleJunctionGable}
      onToggleEdgeGable={handleToggleEdgeGable}
      onAddAsset={handleAddAsset}
      onUpdateAsset={handleUpdateAsset}
      onDeleteAsset={handleDeleteAsset}
      onSelectAsset={handleSelectAsset}
      onAddPitchBreak={handleAddPitchBreak}
      onDeletePitchBreak={handleDeletePitchBreak}
      onSelectPitchBreak={handleSelectPitchBreak}
      flashingAssignments={flashingAssignments}
      assignableLines={assignableLines}
      onSelectLineForFlashing={
        isReadOnlyGeometry ? undefined : (lineId) => setActiveFlashingLineId(lineId)
      }
      readOnlyGeometry={isReadOnlyGeometry}
      customSequenceMap={customSequenceMap}
      completedPlaneIds={installProgress.completedPlaneIds}
      onInstallSelectPlane={handleInstallSelectPlaneTap}
      onOpenAiAssistant={() => setIsAiDrawerOpen(true)}
      onOpenInspector={() => {
        setIsInspectorOpen(true);
        if (isMeasureSplitDesktop) setIsMeasureInspectorOpen(true);
      }}
      planUnderlay={planUnderlay}
      projectPlans={projectPlans}
      onUpdatePlanUnderlay={setPlanUnderlay}
      openPlanModalSignal={openPlanModalSignal}
      selectedPlaneIds={selectedPlaneIds}
      onChangeSelectedPlaneIds={setSelectedPlaneIds}
      selectedEdgeIds={selectedEdgeIds}
      onChangeSelectedEdgeIds={setSelectedEdgeIds}
      selectedSkeletonLineIds={selectedSkeletonLineIds}
      onChangeSelectedSkeletonLineIds={setSelectedSkeletonLineIds}
      onBatchUpdatePlanePitch={handleBatchPlanePitch}
      onBatchClassifyEdges={handleBatchEdgeType}
      onBatchUpdateSkeletonType={handleBatchSkeletonLineType}
      onUndo={handleUndo}
      canUndo={canUndo}
      wallPlan={wallPlan}
      selectedWallFacetId={selectedWallFacetId}
      selectedWallFacetIds={selectedWallFacetIds}
      onSelectWallFacet={handleSelectWallFacet}
      onChangeSelectedWallFacetIds={setSelectedWallFacetIds}
      onOpenWallElevation={handleOpenWallElevation}
      onBuildWallFaces={handleBuildWallFaces}
      onBatchWallUpdate={handleBatchWallUpdate}
      onAddCourtyardHole={handleAddCourtyardHole}
      onRemoveCourtyardHole={handleRemoveCourtyardHole}
      onApplyEaveHeightToFace={handleApplyEaveHeightToFace}
      onApplyEaveHeightToLevel={handleApplyEaveHeightToLevel}
      eaveHeightConflicts={eaveHeightSolution.conflicts}
      flashingConflicts={flashingConflicts}
      pitchConflicts={pitchConflicts}
      recomputeSeq={recomputeSeq}
      isHostActive={isHostActive}
      isFacesDirty={isFacesDirty}
      presetPickState={presetPickState}
      onPickEdgeForPreset={handlePickEdgeForPreset}
      onCancelPresetPick={() => setPresetPickState(null)}
      buildProgress={pipelineBuildStatus}
      onCancelBuild={handleCancelPipelineBuild}
    />
      </div>
    </div>
  );

  const renderMeasureCheckFullView = () => (
    <SiteMeasureCheckView
      project={project}
      planes={planes}
      layout={layoutResult}
      bom={roofBom}
      assignableLines={assignableLines}
      flashingAssignments={flashingAssignments}
      assets={assets}
      wallPlan={wallPlan}
      completenessReport={completenessReport}
      areaSanity={areaSanity}
      auditReport={deterministicAuditReport}
      auditComputing={auditComputing}
      measureLocked={measureLocked}
      sheetOrderMode={sheetOrderMode}
      onChangeSheetOrderMode={handleChangeSheetOrderMode}
      sheetOrderComparison={sheetOrderComparison}
      onSelectPlane={(planeId) => {
        handleSelectPlane(planeId);
        setIsInspectorOpen(true);
      }}
      onUpdatePlaneOrderedSheetLength={handleUpdatePlaneOrderedSheetLength}
      onOpenPlanTab={() => setActiveTab('canvas_plan')}
      onOpenPlaneEditor={(plane) => {
        const edge = levels
          .flatMap((l) => l.outline.edges)
          .find((e) => e.id === plane.eaveEdgeId);
        if (edge) setSelectedEdgeForPlane(edge);
      }}
      onSelectLineForFlashing={(lineId) => setActiveFlashingLineId(lineId)}
      onJumpToCompletenessIssue={handleJumpToCompletenessIssue}
      onApplyDeterministicPatches={handleApplyDeterministicPatches}
      onOpenOrderModal={() => {
        setOrderModalTab('orders');
        setIsOrderModalOpen(true);
      }}
      onRecalculateLayout={handleGenerateLayoutClick}
      onConfirmLockMeasure={handleRequestLockMeasure}
    />
  );

  return (
    <div className={desktopRootClass}>
      {/* Floating Toast Notice (never shifts workspace layout) */}
      {notice && (
        <div className="fixed top-3 left-1/2 -translate-x-1/2 z-[90] max-w-md bg-success-tint text-success border border-success/30 px-4 py-2 rounded-xl text-xs font-bold flex items-center justify-between gap-3 shadow-none animate-in fade-in slide-in-from-top-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-success shrink-0" />
            <span>{notice}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-success hover:text-ink font-bold cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}
      {(layoutComputing || pipelineBuildStatus || isSaving || isTakeoffRunning || auditComputing) && (
        <div className="fixed top-3 right-3 z-[88] inline-flex items-center gap-1.5 rounded-full bg-surface border border-line px-3 py-1.5 text-[11px] font-bold text-ink shadow-none pointer-events-none">
          <Loader2 className="w-3.5 h-3.5 text-cobalt animate-spin" />
          <span>
            {pipelineBuildStatus?.label ||
              (isSaving
                ? 'Saving roof plan…'
                : isTakeoffRunning
                ? 'Running takeoff…'
                : auditComputing
                ? 'Auditing engine…'
                : 'Building sheet plan…')}
          </span>
        </div>
      )}
      {pendingAutoLinesConfirm && !isReadOnlyGeometry && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-[91] max-w-lg w-[calc(100%-24px)] bg-surface border border-warning/30 text-ink px-4 py-2.5 rounded-xl text-xs flex items-center justify-between gap-3 shadow-none">
          <span className="font-bold text-warning">
            Overwrite {pendingAutoLinesConfirm.existingLineCount} existing roof lines &amp; rebuild{' '}
            {pendingAutoLinesConfirm.existingPlaneCount} faces?
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setPendingAutoLinesConfirm(null)}
              className="px-2.5 py-1 rounded-lg bg-raised hover:bg-sunken text-ink-2 font-bold cursor-pointer"
            >
              Keep Existing
            </button>
            <button
              type="button"
              onClick={() => executeAutoLines(pendingAutoLinesConfirm.targetIds)}
              className="px-3 py-1 rounded-lg bg-cobalt hover:bg-cobalt-hover text-white font-bold cursor-pointer"
            >
              Overwrite Lines
            </button>
          </div>
        </div>
      )}

      {embedded ? (
        <MeasureToolbar
        activeTab={activeTab as MeasureViewTab}
        blockersCount={completenessReport.blockersCount}
        canUndo={canUndo}
        isFullscreen={isFullscreen}
        onSelectView={(view: MeasureViewTab) => {
          if (view === "layout_results") {
            handleGenerateLayoutClick();
            setActiveTab("layout_results");
            return;
          }
          if (view === "wall_plan") {
            handleOpenWallElevationVerb();
            return;
          }
          setActiveTab(view);
          if (view === "measure_check") {
            setIsMeasureExpanded(false);
            setIsInspectorOpen(true);
          }
        }}
        onUndo={handleUndo}
        onSave={handleSaveToProject}
        onClearRoofModel={handleClearRoofModel}
        clearBlockedReason={clearBlockedReason}
        clearScopeNote={
          quoteModelScopeNote
        }
        onToggleFullscreen={() => setIsFullscreen((value) => !value)}
        onOpenOrderPack={() => {
          setOrderModalTab("orders");
          setIsOrderModalOpen(true);
        }}
        onOpenAssistant={() => setIsAiDrawerOpen(true)}
        onOpenCopilot={() => setIsAiCopilotOpen(true)}
        onBuildWalls={handleBuildWallFaces}
        onBuildFaces={handleBuildFacesFromClassification}
        onRunTakeoff={handleRunTakeoffPlaybook}
        onAssignFlashings={() => handleAssignStandardFlashings()}
        onPlanScale={() => {
          setActiveTab("canvas_plan");
          setOpenPlanModalSignal((value) => value + 1);
        }}
        onPlanTriage={() => setIsPlanTriageOpen(true)}
        onAerial={() => setIsAerialModalOpen(true)}
        onImport={() => setIsImportModalOpen(true)}
        onStartBlank={handleStartBlank}
        onOpenRules={() => setIsFlashingRulesModalOpen(true)}
        onSelectPreset={handleSelectPreset}
        />
      ) : (
      <div className="bg-surface border border-line rounded-xl px-3 py-2 text-ink shadow-none shrink-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* Zone 1: Back to Job (if opened from Job) + Tools Dock Toggle (lg+) + 3 Primary Modes + Project */}
          <div className="flex flex-wrap items-center gap-2">
            {onBackToJob && project && !embedded && (
              <button
                type="button"
                onClick={() => onBackToJob(project.id)}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-surface hover:bg-raised text-ink border border-line text-xs font-semibold transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                title={`Back to ${project.projectNumber} · ${project.title}`}
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Job</span>
              </button>
            )}

            {lifecycleStage !== 'installing' && (
              <button
                type="button"
                onClick={() => setIsToolsDockOpen((v) => !v)}
                className={`hidden lg:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-bold transition-all cursor-pointer shrink-0 ${
                  isToolsDockOpen
                    ? 'bg-raised text-cobalt border-line-strong'
                    : 'bg-surface hover:bg-raised text-muted border-line hover:text-ink'
                }`}
                title="Toggle Tools Dock"
              >
                <PanelLeft className="w-3.5 h-3.5" />
                <span className="hidden xl:inline">Tools</span>
              </button>
            )}

            <div className="flex items-center p-0.5 bg-paper rounded-xl border border-line">
              {(['quoting', 'measuring', 'installing'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => handleSelectStage(st)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1 whitespace-nowrap shrink-0 ${
                    lifecycleStage === st
                      ? st === 'quoting'
                        ? 'bg-cobalt text-white shadow-none'
                        : st === 'measuring'
                        ? 'bg-cobalt text-white shadow-none'
                        : 'bg-cobalt text-white shadow-none'
                      : 'text-muted hover:text-ink'
                  }`}
                >
                  {st === 'measuring' && measureLocked && <Lock className="w-3 h-3" />}
                  <span>
                    {st === 'quoting'
                      ? 'Quote'
                      : st === 'measuring'
                      ? 'Measure'
                      : 'Install'}
                  </span>
                </button>
              ))}
            </div>

            {project && onBackToJob && !embedded ? (
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => onBackToJob(project.id)}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-surface hover:bg-raised text-ink border border-line text-xs font-semibold transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                  title={`Back to ${project.projectNumber} · ${project.title}`}
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back to Job</span>
                </button>
                <div
                  className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-surface border border-line text-xs font-semibold text-ink max-w-[230px] xl:max-w-[300px] truncate"
                  title={`${project.projectNumber} · ${project.clientName} — ${project.title}`}
                >
                  <span className="font-mono text-cobalt shrink-0">{project.projectNumber}</span>
                  <span className="text-muted shrink-0">·</span>
                  <span className="truncate">{project.clientName}</span>
                </div>
              </div>
            ) : (
              !embedded &&
              projects.length > 0 &&
              onSelectProject && (
                <select
                  value={project?.id || ''}
                  onChange={(e) => onSelectProject(e.target.value)}
                  className="bg-surface border border-line rounded-xl px-2.5 py-1.5 text-xs font-bold text-ink max-w-[180px] xl:max-w-[240px] truncate outline-none cursor-pointer"
                  aria-label="Active Project"
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.projectNumber} · {p.title}
                    </option>
                  ))}
                </select>
              )
            )}
          </div>

          {/* Zone 2: Stage-Owned View Switch + Tablet (<lg) Contextual Tools */}
          <div className="flex items-center gap-1.5">
            {lifecycleStage === 'installing' ? (
              <>
                <div className="flex items-center p-0.5 bg-paper rounded-xl border border-line">
                  <button
                    type="button"
                    onClick={() => setActiveTab('layout_results')}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                      activeTab === 'layout_results'
                        ? 'bg-cobalt text-white shadow-none'
                        : 'text-muted hover:text-ink'
                    }`}
                  >
                    <Package className="w-3.5 h-3.5" />
                    <span>Packs</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('flashing_workshop')}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                      activeTab === 'flashing_workshop'
                        ? 'bg-cobalt text-white shadow-none'
                        : 'text-muted hover:text-ink'
                    }`}
                  >
                    <Ruler className="w-3.5 h-3.5" />
                    <span>Flashing Guide</span>
                  </button>
                </div>

                <div className="relative" ref={installViewsRef}>
                  <button
                    type="button"
                    onClick={() => setIsInstallViewsOpen((v) => !v)}
                    className={`px-2.5 py-1.5 rounded-xl border text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                      activeTab === 'canvas_plan' || activeTab === 'view_3d'
                        ? 'bg-cobalt-tint border-line-strong text-cobalt'
                        : 'bg-surface hover:bg-raised text-ink-2 border-line'
                    }`}
                  >
                    <Compass className="w-3.5 h-3.5 text-cobalt" />
                    <span>
                      {activeTab === 'canvas_plan'
                        ? 'Plan (Read-Only)'
                        : activeTab === 'view_3d'
                        ? '3D (Read-Only)'
                        : 'Field Views'}
                    </span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 text-muted transition-transform ${
                        isInstallViewsOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {isInstallViewsOpen && (
                    <div className="absolute top-full left-0 mt-1.5 w-52 bg-surface border border-line rounded-xl p-1.5 shadow-none z-50 space-y-0.5 animate-in fade-in slide-in-from-top-1">
                      <div className="px-2 py-1 text-[11px] font-mono uppercase text-muted font-bold">
                        Read-Only Site Views
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setIsInstallViewsOpen(false);
                          setActiveTab('canvas_plan');
                        }}
                        className={`w-full text-left px-2.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer ${
                          activeTab === 'canvas_plan'
                            ? 'bg-cobalt text-white'
                            : 'text-ink hover:bg-raised'
                        }`}
                      >
                        <Compass className="w-3.5 h-3.5 text-cobalt" />
                        <span>Roof Plan (Read-Only)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsInstallViewsOpen(false);
                          setActiveTab('view_3d');
                        }}
                        className={`w-full text-left px-2.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer ${
                          activeTab === 'view_3d'
                            ? 'bg-cobalt text-white'
                            : 'text-ink hover:bg-raised'
                        }`}
                      >
                        <Box className="w-3.5 h-3.5 text-cobalt" />
                        <span>3D Model (Read-Only)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsInstallViewsOpen(false);
                          setActiveTab('roof_lay');
                        }}
                        className={`w-full text-left px-2.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer ${
                          activeTab === 'roof_lay'
                            ? 'bg-cobalt text-white'
                            : 'text-ink hover:bg-raised'
                        }`}
                      >
                        <ListOrdered className="w-3.5 h-3.5 text-cobalt" />
                        <span>Roof Lay (Site)</span>
                      </button>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <>
                {/* First-class Measure Submodes: Plan | Aerial | Plan Triage | 3D | Check */}
                <div className="flex items-center p-0.5 bg-paper rounded-xl border border-line">
                  <button
                    type="button"
                    onClick={() => setActiveTab('canvas_plan')}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                      activeTab === 'canvas_plan' && !isAerialModalOpen && !isPlanTriageOpen
                        ? 'bg-cobalt text-white shadow-none'
                        : 'text-ink-2 hover:text-ink'
                    }`}
                  >
                    <Compass className="w-3.5 h-3.5" />
                    <span>Plan</span>
                  </button>

                  <button
                    type="button"
                    disabled={isReadOnlyGeometry}
                    onClick={() => setIsAerialModalOpen(true)}
                    title={isReadOnlyGeometry ? 'Unlock measure to use Aerial intake' : 'Open LINZ Aerial roof takeoff'}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-40 disabled:cursor-not-allowed ${
                      isAerialModalOpen
                        ? 'bg-cobalt text-white shadow-none'
                        : 'text-cobalt hover:text-ink hover:bg-raised'
                    }`}
                  >
                    <Compass className="w-3.5 h-3.5" />
                    <span>Aerial</span>
                  </button>

                  <button
                    type="button"
                    disabled={isReadOnlyGeometry}
                    onClick={() => setIsPlanTriageOpen(true)}
                    title={isReadOnlyGeometry ? 'Unlock measure to use Plan Triage' : 'Open Plan Triage PDF & scale'}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-40 disabled:cursor-not-allowed ${
                      isPlanTriageOpen
                        ? 'bg-cobalt text-white shadow-none'
                        : 'text-cobalt hover:text-ink hover:bg-raised'
                    }`}
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>Plan Triage</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('view_3d')}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                      activeTab === 'view_3d'
                        ? 'bg-cobalt text-white shadow-none'
                        : 'text-ink-2 hover:text-ink'
                    }`}
                  >
                    <Box className="w-3.5 h-3.5" />
                    <span>3D</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('roof_lay')}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                      activeTab === 'roof_lay'
                        ? 'bg-cobalt text-white shadow-none'
                        : 'text-ink-2 hover:text-ink'
                    }`}
                  >
                    <ListOrdered className="w-3.5 h-3.5" />
                    <span>Roof lay</span>
                  </button>

                  {lifecycleStage === 'measuring' && (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('measure_check');
                        setIsMeasureExpanded(false);
                        if (!isMobile) setIsInspectorOpen(true);
                      }}
                      className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                        activeTab === 'measure_check' && !isMeasureExpanded
                          ? 'bg-cobalt text-white shadow-none'
                          : 'text-ink-2 hover:text-ink'
                      }`}
                    >
                      <ClipboardCheck className="w-3.5 h-3.5" />
                      <span>Check</span>
                      {completenessReport.blockersCount > 0 && (
                        <span className="font-mono text-[11px] px-1.5 py-0.2 rounded bg-cobalt text-white tabular-nums">
                          {completenessReport.blockersCount}
                        </span>
                      )}
                    </button>
                  )}
                </div>

                {lifecycleStage === 'measuring' && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('measure_check');
                      setIsMeasureExpanded((v) => (activeTab === 'measure_check' ? !v : true));
                    }}
                    className={`hidden lg:flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                      activeTab === 'measure_check' && isMeasureExpanded
                        ? 'bg-cobalt border-cobalt text-white'
                        : 'bg-surface hover:bg-raised border-line text-ink-2 hover:text-ink'
                    }`}
                    title="Full Measure Tables"
                  >
                    <Ruler className="w-3.5 h-3.5" />
                    <span>Tables</span>
                  </button>
                )}

                {!isToolsDockOpen && (
                  <div className="hidden lg:flex items-center p-0.5 bg-paper rounded-xl border border-line">
                    {!isReadOnlyGeometry && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsTemplateDropdownOpen(false);
                          handleBuildWallFaces();
                        }}
                        title="Build or refresh the wall faces from the roof, with openings, cladding profiles and flashings"
                        className="px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer flex items-center gap-1 text-warning hover:bg-cobalt-hover-tint hover:text-warning whitespace-nowrap"
                      >
                        <Building2 className="w-3.5 h-3.5 text-warning" />
                        <span>{wallPlan?.facets.length ? 'Refresh walls' : 'Build walls'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleOpenWallElevationVerb}
                      title="Open wall openings, cladding profiles, sheet layout and elevation"
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                        activeTab === 'wall_plan' ? 'bg-cobalt text-white' : 'text-muted hover:text-ink'
                      }`}
                    >
                      Walls{wallPlan?.facets.length ? ` · ${wallPlan.facets.length}` : ''}
                    </button>
                    <button
                      type="button"
                      onClick={handleGenerateLayoutClick}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                        activeTab === 'layout_results' ? 'bg-cobalt text-white' : 'text-muted hover:text-ink'
                      }`}
                    >
                      Cuts
                    </button>
                  </div>
                )}

                {/* Tablet (<lg) Tools Dropdown */}
                <div className="relative lg:hidden" ref={templateDropdownRef}>
                  <button
                    type="button"
                    onClick={() => setIsTemplateDropdownOpen(!isTemplateDropdownOpen)}
                    className={`px-2.5 py-1.5 rounded-xl border text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                      activeTab === 'wall_plan' ||
                      activeTab === 'layout_results' ||
                      activeTab === 'flashing_workshop'
                        ? 'bg-cobalt-tint border-line-strong text-cobalt'
                        : 'bg-surface hover:bg-raised text-ink border-line'
                    }`}
                  >
                    <LayoutTemplate className="w-3.5 h-3.5 text-cobalt" />
                    <span>
                      {activeTab === 'wall_plan'
                        ? 'Tools · Elevation'
                        : activeTab === 'layout_results'
                        ? 'Tools · Cuts'
                        : activeTab === 'flashing_workshop'
                        ? 'Tools · Flashings'
                        : 'Tools'}
                    </span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 text-muted transition-transform ${
                        isTemplateDropdownOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {templateDropdownMenu}
                </div>
              </>
            )}
          </div>

          {/* Zone 3: 1 Clear Primary CTA Per Mode + Quiet Utilities */}
          <div className="flex items-center gap-1.5">
            {!measureLocked && lifecycleStage !== 'installing' && (
              <button
                type="button"
                onClick={() => setIsAiCopilotOpen(true)}
                aria-label="Open AI Copilot"
                title="AI Copilot & NZBC Audit"
                className="min-h-11 min-w-11 md:min-h-8 md:min-w-8 px-2 rounded-lg border border-line bg-surface hover:bg-raised text-cobalt flex items-center justify-center cursor-pointer shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5" />
              </button>
            )}
            {lifecycleStage === 'quoting' && (
              <button
                onClick={() => {
                  setOrderModalTab('order_pack');
                  setIsOrderModalOpen(true);
                }}
                className="px-3.5 py-1.5 rounded-xl bg-cobalt hover:bg-cobalt-hover text-white font-bold text-xs shadow-none transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <ShoppingCart className="w-3.5 h-3.5" />
                <span>Generate draft order</span>
              </button>
            )}

            {lifecycleStage === 'measuring' && (
              <>
                <button
                  onClick={() => {
                    setOrderModalTab('order_pack');
                    setIsOrderModalOpen(true);
                  }}
                  className="px-2.5 py-1.5 rounded-xl bg-surface hover:bg-raised text-ink border border-line font-bold text-xs transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <ShoppingCart className="w-3.5 h-3.5 text-cobalt" />
                  <span>Order Pack</span>
                </button>

                {!measureLocked ? (
                  <button
                    onClick={handleRequestLockMeasure}
                    disabled={!completenessReport.canLockMeasure || !areaSanity.ok}
                    className={`px-3.5 py-1.5 rounded-xl text-white font-bold text-xs shadow-none transition-all flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-60 disabled:cursor-not-allowed ${
                      completenessReport.blockersCount > 0 || !areaSanity.ok
                        ? 'bg-cobalt hover:bg-cobalt-hover'
                        : 'bg-cobalt hover:bg-cobalt-hover cursor-pointer'
                    }`}
                    title={
                      !areaSanity.ok && areaSanity.warning
                        ? areaSanity.warning
                        : 'Confirm & lock site measure to emit Order Pack'
                    }
                  >
                    <Lock className="w-3.5 h-3.5" />
                    <span className="tabular-nums">
                      {completenessReport.blockersCount > 0 || !areaSanity.ok
                        ? `Confirm & lock (${Math.max(1, completenessReport.blockersCount)})`
                        : 'Confirm & lock'}
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleUnlockMeasure}
                    className="px-3 py-1.5 rounded-xl bg-warning-tint hover:bg-cobalt-hover-tint border border-warning/30 text-warning text-xs font-bold cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <Unlock className="w-3.5 h-3.5" />
                    <span>Unlock measure</span>
                  </button>
                )}
              </>
            )}

            {lifecycleStage === 'installing' && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleAdvanceNextInstallPack}
                  className={`px-3.5 py-1.5 rounded-xl text-white text-xs font-bold cursor-pointer flex items-center gap-1.5 shadow-none whitespace-nowrap shrink-0 ${
                    installGateBlocked
                      ? 'bg-cobalt hover:bg-cobalt-hover'
                      : 'bg-cobalt hover:bg-cobalt-hover'
                  }`}
                >
                  <Package className="w-3.5 h-3.5" />
                  <span>
                    {installGateBlocked
                      ? 'Lock a measure before install'
                      : nextIncompletePack
                      ? activeTab === 'layout_results'
                        ? `Complete Face ${nextIncompletePack.code}`
                        : `Next pack · Face ${nextIncompletePack.code}`
                      : `All ${activePackList.length} packs done`}
                  </span>
                </button>
                {measureLocked && (
                  <button
                    type="button"
                    onClick={handleUnlockMeasure}
                    className="px-2 py-1.5 rounded-xl bg-surface hover:bg-raised border border-line text-warning text-[11px] font-bold cursor-pointer flex items-center gap-1 whitespace-nowrap shrink-0"
                    title="Unlock for variation"
                  >
                    <Unlock className="w-3 h-3" />
                    <span>Unlock</span>
                  </button>
                )}
              </div>
            )}

            {lifecycleStage !== 'installing' && (
              <button
                onClick={() => setIsAiDrawerOpen(true)}
                className="px-2.5 py-1.5 rounded-xl bg-surface hover:bg-raised text-cobalt border border-line font-bold text-xs transition-all cursor-pointer flex items-center gap-1 whitespace-nowrap shrink-0"
                title="Stage Assistant"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Assistant</span>
              </button>
            )}

            <button
              onClick={() => setIsInspectorOpen(!isInspectorOpen)}
              className={`px-2.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer border flex items-center gap-1.5 shrink-0 ${
                isInspectorOpen
                  ? 'bg-raised text-cobalt border-line-strong'
                  : 'bg-surface hover:bg-raised text-muted border-line hover:text-ink'
              }`}
              title={
                lifecycleStage === 'installing'
                  ? 'Toggle Job Spec Panel'
                  : isMeasureSplitDesktop
                  ? 'Toggle Measure & Inspect Dock'
                  : 'Toggle Inspect Panel'
              }
            >
              <Sliders className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">
                {lifecycleStage === 'installing' ? 'Job Spec' : 'Inspect'}
              </span>
            </button>

            {embedded && (
              <button
                onClick={() => setIsFullscreen(!isFullscreen)}
                className="p-2 rounded-xl bg-surface hover:bg-raised text-cobalt border border-line text-xs font-bold transition-all cursor-pointer shrink-0"
                title={isFullscreen ? 'Exit Fullscreen Studio' : 'Expand Fullscreen Studio'}
              >
                {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              </button>
            )}

            <button
              onClick={handleSaveToProject}
              disabled={isSaving}
              className="p-2 rounded-xl bg-surface hover:bg-raised text-success border border-line text-xs font-bold transition-all cursor-pointer shrink-0 disabled:opacity-60"
              title={isSaving ? 'Saving Roof Model…' : 'Save Roof Model & Stage'}
            >
              {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </div>

      )}
      {/* 2. FULL-VIEWPORT MULTI-COLUMN CAD WORKSPACE */}
      <div className="flex-1 min-h-0 flex flex-row w-full relative overflow-hidden bg-paper">
        {/* LEFT PERSISTENT TOOLS DOCK (Desktop lg+, hidden in Install stage for purity) */}
        {!embedded && isToolsDockOpen && lifecycleStage !== 'installing' && (
          <aside className="hidden lg:flex w-40 xl:w-44 shrink-0 bg-surface border-r border-line flex-col h-full min-h-0 overflow-y-auto p-2.5 gap-3">
            {/* Workspace Views */}
            <div className="space-y-1">
              <div className="px-2 py-0.5 text-[11px] font-mono uppercase tracking-wider text-muted font-bold">
                Workspace
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('canvas_plan')}
                className={`w-full text-left px-2.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer ${
                  activeTab === 'canvas_plan'
                    ? 'bg-cobalt text-white shadow-none'
                    : 'text-ink-2 hover:bg-raised hover:text-ink'
                }`}
              >
                <Compass className="w-3.5 h-3.5 shrink-0" />
                <span>Site Plan (Roof + Walls)</span>
              </button>

              {lifecycleStage === 'measuring' && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('measure_check');
                    setIsMeasureExpanded(false);
                    setIsInspectorOpen(true);
                                  }}
                  className={`w-full text-left px-2.5 py-2 rounded-xl text-xs font-bold flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                    activeTab === 'measure_check'
                      ? 'bg-cobalt text-white shadow-none'
                      : 'text-ink-2 hover:bg-raised hover:text-ink'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <ClipboardCheck className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Measure Checklist</span>
                  </span>
                  {completenessReport.blockersCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded bg-cobalt text-white font-mono text-[11px] tabular-nums shrink-0">
                      {completenessReport.blockersCount}
                    </span>
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={() => setActiveTab('view_3d')}
                className={`w-full text-left px-2.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer ${
                  activeTab === 'view_3d'
                    ? 'bg-cobalt text-white shadow-none'
                    : 'text-ink-2 hover:bg-raised hover:text-ink'
                }`}
              >
                <Box className="w-3.5 h-3.5 shrink-0" />
                <span>3D Model</span>
              </button>

              <button
                type="button"
                onClick={handleGenerateLayoutClick}
                className={`w-full text-left px-2.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer ${
                  activeTab === 'layout_results'
                    ? 'bg-cobalt text-white shadow-none'
                    : 'text-ink-2 hover:bg-raised hover:text-ink'
                }`}
              >
                <Scissors className="w-3.5 h-3.5 shrink-0" />
                <span>Sheet Cuts &amp; Offcuts</span>
              </button>

              <button
                type="button"
                onClick={handleOpenWallElevationVerb}
                className={`w-full text-left px-2.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer ${
                  activeTab === 'wall_plan'
                    ? 'bg-cobalt text-white shadow-none'
                    : 'text-ink-2 hover:bg-raised hover:text-ink'
                }`}
              >
                <Sliders className="w-3.5 h-3.5 shrink-0" />
                <span>Wall Openings &amp; Elev</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('flashing_workshop')}
                className={`w-full text-left px-2.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer ${
                  activeTab === 'flashing_workshop'
                    ? 'bg-cobalt text-white shadow-none'
                    : 'text-ink-2 hover:bg-raised hover:text-ink'
                }`}
              >
                <Ruler className="w-3.5 h-3.5 shrink-0" />
                <span>Flashings Workshop</span>
              </button>
            </div>

            {/* Site Actions (Verbs) */}
            {!isReadOnlyGeometry && (
              <div className="space-y-1 pt-2 border-t border-line">
                <div className="px-2 py-0.5 text-[11px] font-mono uppercase tracking-wider text-muted font-bold">
                  Site Actions
                </div>
                <button
                  type="button"
                  onClick={handleBuildWallFaces}
                  className="w-full text-left px-2.5 py-2 rounded-xl text-xs font-bold flex items-center justify-between gap-2 text-warning hover:bg-cobalt-hover-tint transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <Building2 className="w-3.5 h-3.5 text-warning shrink-0" />
                    <span className="truncate">
                      {wallPlan?.facets.length ? 'Refresh walls' : 'Build walls from roof'}
                    </span>
                  </span>
                  {wallPlan && wallPlan.facets.length > 0 && (
                    <span className="text-[11px] font-mono text-warning tabular-nums shrink-0">
                      {wallPlan.facets.length}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleBuildFacesFromClassification}
                  className="w-full text-left px-2.5 py-2 rounded-xl text-xs font-bold flex items-center justify-between gap-2 text-cobalt hover:bg-cobalt-tint transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <Compass className="w-3.5 h-3.5 text-cobalt shrink-0" />
                    <span className="truncate">Build faces from edges</span>
                  </span>
                  {planes.length > 0 && (
                    <span className="text-[11px] font-mono text-cobalt tabular-nums shrink-0">
                      {planes.length}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleRunTakeoffPlaybook}
                  className="w-full text-left px-2.5 py-2 rounded-xl text-xs font-bold flex items-center justify-between gap-2 text-success bg-success-tint hover:bg-success-tint border border-success/30 transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <Play className="w-3.5 h-3.5 text-success shrink-0" />
                    <span className="truncate">Run takeoff</span>
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => handleAssignStandardFlashings()}
                  className="w-full text-left px-2.5 py-2 rounded-xl text-xs font-bold flex items-center justify-between gap-2 text-warning hover:bg-cobalt-hover-tint transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <Ruler className="w-3.5 h-3.5 text-warning shrink-0" />
                    <span className="truncate">Assign flashings</span>
                  </span>
                  {flashingAssignments.length > 0 && (
                    <span className="text-[11px] font-mono text-warning tabular-nums shrink-0">
                      {flashingAssignments.length}
                    </span>
                  )}
                </button>

                {!measureLocked && (
                  <div className="mt-1 p-2 rounded-xl bg-paper border border-line space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-mono uppercase tracking-wider text-muted font-bold">
                        Rule Context
                      </span>
                      <button
                        type="button"
                        onClick={() => setIsFlashingRulesModalOpen(true)}
                        className="text-[11px] font-bold text-cobalt hover:text-cobalt cursor-pointer"
                      >
                        Flashing rules
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-1 text-[11px]">
                      <select
                        value={windZoneCode}
                        onChange={(e) => setWindZoneCode(e.target.value as WindZoneCode)}
                        className="bg-surface border border-line rounded-lg px-1.5 py-1 text-ink font-bold outline-none cursor-pointer"
                        aria-label="Wind Zone"
                      >
                        {(['L', 'M', 'H', 'VH', 'EH'] as const).map((wz) => (
                          <option key={wz} value={wz}>Wind {wz}</option>
                        ))}
                      </select>
                      <select
                        value={ventedRidge}
                        onChange={(e) => setVentedRidge(e.target.value as VentedRidgeOption)}
                        className="bg-surface border border-line rounded-lg px-1.5 py-1 text-ink font-bold outline-none cursor-pointer"
                        aria-label="Vented Ridge"
                      >
                        <option value="none">Std Ridge</option>
                        <option value="RV10P">RV10P</option>
                      </select>
                    </div>
                    <select
                      value={roofProfileFamily}
                      onChange={(e) =>
                        setRoofProfileFamily(e.target.value as Exclude<RoofProfileFamily, '*'>)
                      }
                      className="w-full bg-surface border border-line rounded-lg px-1.5 py-1 text-[11px] text-ink font-bold outline-none cursor-pointer"
                      aria-label="Roof Profile Family"
                    >
                      <option value="corrugate">Profile: Corrugate</option>
                      <option value="trapezoidal">Profile: Trapezoidal</option>
                      <option value="standing_seam">Profile: Standing Seam</option>
                    </select>
                  </div>
                )}

                <button
                  type="button"
                  disabled={!canUndo}
                  onClick={handleUndo}
                  className="w-full text-left px-2.5 py-2 rounded-xl text-xs font-bold flex items-center justify-between gap-2 text-ink-2 hover:bg-raised disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <Undo2 className="w-3.5 h-3.5 text-warning shrink-0" />
                    <span>Undo Edit</span>
                  </span>
                  <span className="text-[11px] font-mono text-muted">⌘Z</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('canvas_plan');
                    setOpenPlanModalSignal((s) => s + 1);
                  }}
                  className="w-full text-left px-2.5 py-2 rounded-xl text-xs font-bold text-warning hover:bg-cobalt-hover-tint flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <FileImage className="w-3.5 h-3.5 shrink-0" />
                  <span>2-Pt Plan Scale</span>
                </button>

                <button
                  type="button"
                  onClick={() => setIsPlanTriageOpen(true)}
                  className="w-full text-left px-2.5 py-2 rounded-xl text-xs font-bold text-cobalt hover:bg-cobalt-tint flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 shrink-0" />
                  <span>Plan Triage</span>
                </button>

                <button
                  type="button"
                  onClick={() => setIsAerialModalOpen(true)}
                  className="w-full text-left px-2.5 py-2 rounded-xl text-xs font-bold text-cobalt hover:bg-cobalt-tint flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <Compass className="w-3.5 h-3.5 shrink-0" />
                  <span>Aerial</span>
                </button>

                <button
                  type="button"
                  onClick={() => setIsImportModalOpen(true)}
                  className="w-full text-left px-2.5 py-2 rounded-xl text-xs font-bold text-cobalt hover:bg-cobalt-tint flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5 shrink-0" />
                  <span>Import SVG / DXF</span>
                </button>

                <button
                  type="button"
                  onClick={handleStartBlank}
                  className="w-full text-left px-2.5 py-2 rounded-xl text-xs font-bold text-success hover:bg-success-tint flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  <span>Draw Blank</span>
                </button>
              </div>
            )}

            {/* Collapsible Roof Presets */}
            {!isReadOnlyGeometry && (
              <div className="pt-2 border-t border-line">
                <button
                  type="button"
                  onClick={() => setIsPresetsExpanded((v) => !v)}
                  className="w-full px-2 py-1 flex items-center justify-between text-[11px] font-mono uppercase tracking-wider text-muted hover:text-ink font-bold cursor-pointer"
                >
                  <span>Roof Presets</span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform ${
                      isPresetsExpanded ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                {isPresetsExpanded && (
                  <div className="mt-1 space-y-0.5">
                    {[
                      { key: 'rectangle_14x10' as const, label: '14 m × 10m Hip & Ridge' },
                      { key: 'l_shape_standard' as const, label: 'L-Shape Valley & Hips' },
                      { key: 'straight_gable' as const, label: 'Classic Duo-Pitch Gable' },
                      { key: 't_shape' as const, label: 'T-Shape Villa' },
                      { key: 'two_storey_split' as const, label: '2-Storey Upper + Lower' },
                      { key: 'cascading_terrace' as const, label: 'Cascading Terraced Roof' }
                    ].map((item) => (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => handleSelectPreset(item.key)}
                        className={`w-full text-left px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center justify-between transition-colors cursor-pointer ${
                          selectedPreset === item.key
                            ? 'bg-cobalt text-white'
                            : 'text-ink-2 hover:bg-raised hover:text-ink'
                        }`}
                      >
                        <span className="truncate">{item.label}</span>
                        {selectedPreset === item.key && <span className="text-[11px]">✓</span>}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </aside>
        )}

        {/* CENTER WORKSPACE COLUMN (Canvas / 3D / Views + Quiet Status Strip) */}
        <div className="flex-1 min-w-0 h-full min-h-0 flex flex-col overflow-hidden">
          {!isFullscreen && (
            <section
              data-testid="measure-purpose"
              aria-label="What this Measure view does"
              className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-line bg-surface px-3 py-2 text-xs text-ink-2"
            >
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-ink">{measureGuide.does}</p>
                <p className="mt-0.5 text-[11px] leading-snug text-muted">
                  {measureGuide.needs} <span className="text-ink-2">{measureGuide.next}</span>
                </p>
              </div>
              {(activeTab === 'canvas_plan' || activeTab === 'measure_check') && !isReadOnlyGeometry && (
                <button
                  type="button"
                  onClick={() => setIsPlanTriageOpen(true)}
                  className="inline-flex min-h-[44px] md:min-h-[36px] shrink-0 items-center rounded-lg border border-line bg-surface px-2.5 text-xs font-semibold text-cobalt transition-colors hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cobalt"
                >
                  Trace roof
                </button>
              )}
              <button
                type="button"
                data-testid="measure-next-step"
                onClick={() => {
                  if (measureGuide.toggleTools) {
                    setIsMobileToolsOpen((open) => !open);
                    setIsToolsDockOpen((open) => !open);
                    return;
                  }
                  if (measureGuide.lock) {
                    handleRequestLockMeasure();
                    return;
                  }
                  setActiveTab(measureGuide.tab);
                  if (measureGuide.tab === 'measure_check') {
                    setIsMeasureExpanded(false);
                    if (!isMobile) setIsInspectorOpen(true);
                  }
                }}
                className="inline-flex min-h-[44px] md:min-h-[36px] shrink-0 items-center rounded-lg border border-line bg-raised px-2.5 text-xs font-semibold text-cobalt transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cobalt"
              >
                {measureGuide.action}
              </button>
            </section>
          )}
          <div
            className={
              isCanvasHeroMode
                ? 'flex-1 min-w-0 min-h-0 relative flex flex-col overflow-hidden p-1.5'
                : 'flex-1 min-w-0 min-h-0 relative overflow-y-auto overflow-x-hidden flex flex-col p-2.5 sm:p-3'
            }
          >
            {activeTab === 'canvas_plan' && renderPlanCanvas()}

            {isMeasureSplitDesktop && activeTab === 'measure_check' && (
              <>
                <div className="hidden lg:flex flex-1 min-h-0 min-w-0 flex-col">
                  {renderPlanCanvas()}
                </div>
                <div className="lg:hidden flex-1 min-h-0 overflow-y-auto">
                  {renderMeasureCheckFullView()}
                </div>
              </>
            )}

            {activeTab === 'measure_check' && !isMeasureSplitDesktop && renderMeasureCheckFullView()}

            {activeTab === 'wall_plan' && (
              <WallPlanWorkspace
                key={wallViewKey}
                wallPlan={wallPlan}
                levels={levels}
                roofPlanes={planes}
                projectPlans={projectPlans}
                planUnderlay={planUnderlay}
                selectedWallFacetId={selectedWallFacetId}
                onSelectWallFacet={handleSelectWallFacet}
                onUpdateWallPlan={handleUpdateWallPlan}
                onUpdateWallFacet={handleUpdateWallFacet}
                onBatchUpdateFacets={handleBatchWallUpdate}
                wallFilterMode={wallFilterMode}
                onChangeWallFilterMode={setWallFilterMode}
                multiSelectedFacetIds={selectedWallFacetIds}
                onChangeMultiSelectedFacetIds={setSelectedWallFacetIds}
                onBuildRoofFromWalls={handleBuildRoofFromWallPlan}
                initialSubView={wallSubView}
                readOnly={isReadOnlyGeometry}
              />
            )}

            {activeTab === 'view_3d' && (
              <ExactRoofing3DViewer
                outline={outline}
                skeleton={skeleton}
                planes={planes}
                levels={levels}
                assets={assets}
                pitchBreaks={pitchBreaks}
                wallPlan={wallPlan}
                selectedPlaneId={selectedPlaneId}
                onSelectPlane={handleSelectPlane}
                selectedWallFacetId={selectedWallFacetId}
                onSelectWallFacet={handleSelectWallFacet}
                wallFilterMode={wallFilterMode}
                onChangeWallFilterMode={setWallFilterMode}
                roofProfileName={project?.profile}
                coilColorName={project?.colorName}
                jobTitle={project?.title || project?.siteAddress}
                eaveHeightConflicts={eaveHeightSolution.conflicts}
                flashingConflicts={flashingConflicts}
                pitchConflicts={pitchConflicts}
                flashingAssignments={flashingAssignments}
                assignableLines={assignableLines}
                selectedFlashingLineId={activeFlashingLineId}
                onSelectFlashingLine={(lineId) => {
                  if (!isReadOnlyGeometry && lineId) setActiveFlashingLineId(lineId);
                }}
                offcutPlan={layoutResult?.offcutPlan || null}
              />
            )}

            {activeTab === 'layout_results' && (
              installGateBlocked ? (
                <div className="h-full flex items-center justify-center p-6">
                  <div className="bg-surface border border-warning/30 rounded-xl p-6 max-w-md text-center space-y-3">
                    <Lock className="w-8 h-8 text-warning mx-auto" />
                    <div className="text-base font-bold text-ink">Lock a measure before install</div>
                    <p className="text-xs text-muted">
                      Install packs, practical sheet lengths, flashing sticks, and shop notes are served strictly from a locked measured EnvelopeSnapshot.
                    </p>
                    <button
                      type="button"
                      onClick={() => handleSelectStage('measuring')}
                      className="px-4 py-2 rounded-xl bg-cobalt hover:bg-cobalt-hover text-white text-xs font-bold cursor-pointer"
                    >
                      Go to Measure &amp; Lock
                    </button>
                  </div>
                </div>
              ) : installLayout ? (
                <OffcutLayoutVisualizer
                  layout={installLayout}
                  planes={installPlanes}
                  selectedPlaneId={selectedPlaneId}
                  startPlaneId={startPlaneId || installLayout?.startPlaneId || null}
                  onSetStartPlane={isReadOnlyGeometry ? undefined : handleSetStartPlane}
                  onSelectPlane={handleSelectPlane}
                  projectName={
                    project?.title ||
                    (selectedPreset === 'l_shape_standard'
                      ? 'L-Shape Hip & Valley'
                      : selectedPreset === 'straight_gable'
                      ? 'Classic Duo-Pitch Gable'
                      : selectedPreset === 't_shape'
                      ? 'T-Shape Villa'
                      : selectedPreset === 'two_storey_split'
                      ? '2-Storey Split Roof'
                      : selectedPreset === 'cascading_terrace'
                      ? 'Cascading Terraced Roof'
                      : '14 m × 10m Hip & Valley')
                  }
                  siteAddress={project?.siteAddress}
                  roofProfileLabel={project?.profile}
                  coilColorLabel={project?.colorName}
                  windZoneLabel={project?.windZone}
                  onRegenerateLayout={isReadOnlyGeometry ? undefined : handleGenerateLayoutClick}
                  onOpenPlaneEditor={
                    isReadOnlyGeometry
                      ? undefined
                      : (plane) => {
                          const edge = levels
                            .flatMap((l) => l.outline.edges)
                            .find((e) => e.id === plane.eaveEdgeId);
                          if (edge) setSelectedEdgeForPlane(edge);
                        }
                  }
                  lifecycleStage={lifecycleStage}
                  measureLocked={measureLocked}
                  roofingPacks={activePackList}
                  installProgress={installProgress}
                  onUpdateInstallProgress={handleUpdateInstallProgress}
                  sheetOrderMode={sheetOrderMode}
                  onChangeSheetOrderMode={
                    measureLocked || lifecycleStage === 'installing'
                      ? undefined
                      : handleChangeSheetOrderMode
                  }
                  sheetOrderComparison={sheetOrderComparison}
                />
              ) : layoutComputing ? (
                <div className="h-full flex items-center justify-center p-6">
                  <div className="bg-surface border border-line rounded-xl p-6 max-w-md text-center space-y-2.5">
                    <Loader2 className="w-8 h-8 text-cobalt mx-auto animate-spin" />
                    <div className="text-base font-bold text-ink">Building sheet plan…</div>
                    <p className="text-xs text-muted">
                      Calculating sheet cuts and offcut reuse for this roof.
                    </p>
                  </div>
                </div>
              ) : layoutError ? (
                <div className="h-full flex items-center justify-center p-6">
                  <div className="bg-surface border border-danger/30 rounded-xl p-6 max-w-md text-center space-y-2.5">
                    <AlertTriangle className="w-8 h-8 text-danger mx-auto" />
                    <div className="text-base font-bold text-ink">Could not build sheet plan</div>
                    <p className="text-xs text-muted">{layoutError}</p>
                  </div>
                </div>
              ) : (
                <div className="h-full flex items-center justify-center p-6">
                  <div className="bg-surface border border-line rounded-xl p-6 max-w-md text-center space-y-2.5">
                    <Package className="w-8 h-8 text-muted mx-auto" />
                    <div className="text-base font-bold text-ink">No sheet packs computed yet</div>
                    <p className="text-xs text-muted">
                      Define roof faces in Quote or Measure first to generate pack sequencing and cut sheets.
                    </p>
                  </div>
                </div>
              )
            )}

            {activeTab === 'roof_lay' && (
              <RoofLayScreen
                layout={layoutResult}
                planes={planes}
                siteOverride={siteOverride}
                profileKey={offcutProfileKeyForFamily(roofProfileFamily)}
              profile={activeRoofProfile}
                layoutComputing={layoutComputing}
                projectTitle={project?.title}
                siteAddress={project?.siteAddress}
                revisionUnknown={project?.layoutPlanRevisionStatus === 'revision unknown'}
                onApply={handleApplyRoofLay}
              />
            )}

            {activeTab === 'flashing_workshop' && (
              <div className="p-1 sm:p-2">
                {lifecycleStage === 'installing' ? (
                  installGateBlocked ? (
                    <div className="h-full flex items-center justify-center p-6">
                      <div className="bg-surface border border-warning/30 rounded-xl p-6 max-w-md text-center space-y-3">
                        <Lock className="w-8 h-8 text-warning mx-auto" />
                        <div className="text-base font-bold text-ink">Lock a measure before install</div>
                        <p className="text-xs text-muted">
                          Flashing stick counts and shop notes require a locked measured EnvelopeSnapshot.
                        </p>
                        <button
                          type="button"
                          onClick={() => handleSelectStage('measuring')}
                          className="px-4 py-2 rounded-xl bg-cobalt hover:bg-cobalt-hover text-white text-xs font-bold cursor-pointer"
                        >
                          Go to Measure &amp; Lock
                        </button>
                      </div>
                    </div>
                  ) : (
                    <ContractorFlashingGuide
                      project={project}
                      assignableLines={installAssignableLines}
                      assignments={installAssignments}
                      libraryProfiles={libraryProfiles}
                      bom={installBom}
                    />
                  )
                ) : (
                  <FlashingWorkshop
                    view={flashingWorkshopView}
                    onChangeView={setFlashingWorkshopView}
                    projects={projects.length > 0 ? projects : project ? [project] : []}
                    project={project}
                    activeMemberName={activeMemberName || 'Archtech team'}
                      roofAssignments={flashingAssignments}
                    initialProfileId={workshopInitialProfileId}
                    onUpdateProject={onUpdateProject}
                  />
                )}
              </div>
            )}
          </div>

          <div className="hidden h-7 shrink-0 items-center justify-between gap-3 border-t border-line bg-surface px-3 text-[11px] tabular-nums text-ink-2 lg:flex">
            <div className="flex min-w-0 items-center gap-2 truncate">
              <span className="font-semibold text-ink">
                {lifecycleStage === "quoting"
                  ? "Quote · Draft"
                  : lifecycleStage === "measuring"
                  ? measureLocked
                    ? "Measure · Locked"
                    : "Measure · Open"
                  : measureLocked
                  ? "Install · Locked"
                  : "Install"}
              </span>
              <span className="text-muted">·</span>
              <span>
                {levels.length} {levels.length === 1 ? "tier" : "tiers"} · {planes.length}{" "}
                {planes.length === 1 ? "face" : "faces"} · {wallPlan?.facets.length || 0} walls
              </span>
              <span className="hidden text-muted xl:inline">·</span>
              <span className="hidden xl:inline">
                {sheetOrderMode === "practical" ? "Practical cuts" : "Optimized cuts"} ·{" "}
                {roofBom.totalOrderedLm.toFixed(1)} m
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <span>{areaSanity.modeledAreaM2.toFixed(1)} m²</span>
              <span className={hasAnySelection ? "font-semibold text-cobalt" : "text-muted"}>
                {selectionSummaryLabel}
              </span>
              {hasAnySelection && (
                <button
                  type="button"
                  onClick={() => {
                    clearMultiSelections();
                    setSelectedPlaneId(null);
                    setSelectedAssetId(null);
                    setSelectedPitchBreakId(null);
                    setSelectedWallFacetId(null);
                  }}
                  className="font-semibold text-muted hover:text-ink"
                >
                  Clear
                </button>
              )}
            </div>
          </div>
        </div>

        {/* RIGHT DOCK: Always-on Check panel in Measure split view (lg+); standard inspector otherwise */}
        {isMeasureSplitDesktop ? (
          <>
            <AnimatePresence>
                <motion.aside
                  variants={inspectorDrawerVariants}
                  initial={reduced ? false : 'closed'}
                  animate="open"
                  exit={reduced ? undefined : 'closed'}
                  className="hidden lg:flex w-80 shrink-0 bg-surface border-l border-line flex-col h-full min-h-0 z-20"
                >
                  <div className="px-3 py-2 border-b border-line flex items-center justify-between gap-2 shrink-0 bg-surface">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-muted">
                      Check
                    </span>
                    {completenessReport.blockersCount > 0 && (
                      <span className="rounded bg-danger-tint px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums text-danger">
                        {completenessReport.blockersCount}
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setIsMeasureExpanded(true)}
                    className="px-2 py-1 rounded-lg bg-raised hover:bg-raised border border-line text-[11px] font-bold text-ink-2 hover:text-ink cursor-pointer"
                  >
                    Full Tables
                  </button>
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3 text-xs">
                    {/* Readiness & Lock Summary */}
                    <div
                      className={`p-3 rounded-xl border space-y-2 ${
                        measureLocked
                          ? 'bg-warning-tint border-warning'
                          : completenessReport.blockersCount > 0
                          ? 'bg-danger-tint border-danger'
                          : 'bg-success-tint border-success'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="font-bold text-ink flex items-center gap-1.5">
                          {measureLocked ? (
                            <Lock className="w-3.5 h-3.5 text-warning" />
                          ) : completenessReport.blockersCount > 0 ? (
                            <AlertTriangle className="w-3.5 h-3.5 text-danger" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5 text-success" />
                          )}
                          <span>
                            {measureLocked
                              ? 'Measure Locked'
                              : completenessReport.blockersCount > 0
                              ? `${completenessReport.blockersCount} Blocker${completenessReport.blockersCount === 1 ? '' : 's'} Open`
                              : 'Ready to Lock Measure'}
                          </span>
                        </div>
                        <span className="font-mono text-[11px] text-muted tabular-nums">
                          {completenessReport.warningsCount} warn
                        </span>
                      </div>

                      {!areaSanity.ok && areaSanity.warning && (
                        <div className="p-2 rounded-lg bg-danger-tint border border-danger text-[11px] font-bold text-danger flex items-start gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 text-danger shrink-0 mt-0.5" />
                          <span>{areaSanity.warning}</span>
                        </div>
                      )}

                      {!measureLocked &&
                        (completenessReport.blockersCount > 0 || !areaSanity.ok ? (
                          <div className="flex items-start gap-1.5 rounded-lg border border-danger bg-danger-tint px-3 py-2 text-[11px] font-semibold text-danger">
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            <span>
                              {completenessReport.blockersCount > 0
                                ? `Fix ${completenessReport.blockersCount} blocker${completenessReport.blockersCount === 1 ? '' : 's'} to lock this measure.`
                                : 'Resolve the area check to lock this measure.'}
                            </span>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={handleRequestLockMeasure}
                            className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-cobalt py-2 text-xs font-bold text-white transition-colors hover:bg-cobalt-hover"
                          >
                            <Lock className="w-3.5 h-3.5" />
                            <span>Confirm &amp; lock</span>
                          </button>
                        ))}
                    </div>

                    {/* Completeness Issues */}
                    {!measureLocked && completenessReport.issues.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-mono uppercase tracking-wider text-muted font-bold">
                          Completeness Items ({completenessReport.issues.length})
                        </div>
                        <div className="space-y-1.5">
                          {completenessReport.issues.map((issue) => (
                            <div
                              key={issue.id}
                              className="p-2.5 rounded-xl bg-raised border border-line flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <div className="font-bold text-ink line-clamp-2 leading-snug">
                                  <span
                                    className={
                                      issue.severity === 'blocker'
                                        ? 'text-danger mr-1'
                                        : 'text-warning mr-1'
                                    }
                                  >
                                    [{issue.severity === 'blocker' ? 'Blocker' : 'Warn'}]
                                  </span>
                                  {issue.title}
                                </div>
                                <div className="text-[11px] text-muted line-clamp-2 leading-snug">
                                  {issue.detail}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleJumpToCompletenessIssue(issue)}
                                className="px-2.5 py-1 rounded-lg bg-cobalt hover:bg-cobalt-hover text-white text-[11px] font-bold cursor-pointer shrink-0"
                              >
                                Fix
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Deterministic Audit Safe Patches */}
                    {!measureLocked && (deterministicAuditReport?.recommendedPatches.length ?? 0) > 0 && (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-mono uppercase tracking-wider text-cobalt font-bold">
                            Safe System Fixes ({deterministicAuditReport!.recommendedPatches.length})
                          </span>
                          {deterministicAuditReport!.recommendedPatches.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                handleApplyDeterministicPatches(
                                  deterministicAuditReport!.recommendedPatches
                                )
                              }
                              className="px-2 py-0.5 rounded bg-cobalt hover:bg-cobalt-hover text-white text-[11px] font-bold cursor-pointer"
                            >
                              Apply All
                            </button>
                          )}
                        </div>
                        <div className="space-y-1.5">
                          {deterministicAuditReport!.recommendedPatches.map((patch) => (
                            <div
                              key={patch.id}
                              className="p-2.5 rounded-xl bg-raised border border-line flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <div className="font-bold text-ink line-clamp-2 leading-snug">{patch.label}</div>
                                <div className="text-[11px] text-muted line-clamp-2 leading-snug">
                                  {patch.reason}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleApplyDeterministicPatches([patch])}
                                className="px-2 py-1 rounded-lg bg-raised hover:bg-cobalt text-cobalt hover:text-white text-[11px] font-bold cursor-pointer shrink-0"
                              >
                                Apply
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Sheet Cut Mode & Totals */}
                    <div className="p-3 rounded-xl bg-raised border border-line space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-mono uppercase tracking-wider text-muted font-bold">
                          Sheet Lengths
                        </span>
                        <span className="font-mono font-bold text-cobalt tabular-nums">
                          {(isUsingFrozenMeasured ? installBom : roofBom).totalSheetsCount} sheets ·{' '}
                          {(isUsingFrozenMeasured ? installBom : roofBom).totalOrderedLm.toFixed(1)} m
                        </span>
                      </div>
                      {!measureLocked && (
                        <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-surface border border-line">
                          {(['practical', 'optimized'] as const).map((mode) => (
                            <button
                              key={mode}
                              type="button"
                              onClick={() => handleChangeSheetOrderMode(mode)}
                              className={`py-1 rounded-md text-[11px] font-bold cursor-pointer ${
                                sheetOrderMode === mode
                                  ? 'bg-cobalt text-white'
                                  : 'text-muted hover:text-ink'
                              }`}
                            >
                              {mode === 'practical' ? 'Practical' : 'Optimized'}
                            </button>
                          ))}
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => setIsMeasureExpanded(true)}
                        className="w-full py-1.5 rounded-lg bg-raised hover:bg-raised border border-line text-[11px] font-bold text-ink-2 cursor-pointer"
                      >
                        Open Full Sheet &amp; Line Tables
                      </button>
                    </div>

                    {!measureLocked && (
                      <div className="space-y-2 rounded-xl border border-line bg-surface p-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-muted">
                            Rule context
                          </span>
                          <button
                            type="button"
                            onClick={() => setIsFlashingRulesModalOpen(true)}
                            className="text-[11px] font-semibold text-cobalt hover:underline"
                          >
                            Flashing rules
                          </button>
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          <select
                            value={windZoneCode}
                            onChange={(e) => setWindZoneCode(e.target.value as WindZoneCode)}
                            className="h-8 rounded border border-line bg-raised px-1.5 text-[11px] font-semibold text-ink"
                            aria-label="Wind Zone"
                          >
                            {(["L", "M", "H", "VH", "EH"] as const).map((wz) => (
                              <option key={wz} value={wz}>Wind {wz}</option>
                            ))}
                          </select>
                          <select
                            value={ventedRidge}
                            onChange={(e) => setVentedRidge(e.target.value as VentedRidgeOption)}
                            className="h-8 rounded border border-line bg-raised px-1.5 text-[11px] font-semibold text-ink"
                            aria-label="Vented Ridge"
                          >
                            <option value="none">Std ridge</option>
                            <option value="RV10P">RV10P</option>
                          </select>
                        </div>
                        <select
                          value={roofProfileFamily}
                          onChange={(e) =>
                            setRoofProfileFamily(e.target.value as Exclude<RoofProfileFamily, "*">)
                          }
                          className="h-8 w-full rounded border border-line bg-raised px-1.5 text-[11px] font-semibold text-ink"
                          aria-label="Roof Profile Family"
                        >
                          <option value="corrugate">Profile: Corrugate</option>
                          <option value="trapezoidal">Profile: Trapezoidal</option>
                          <option value="standing_seam">Profile: Standing Seam</option>
                        </select>
                      </div>
                    )}

                    {/* Unassigned Structural Flashings */}
                    {missingStructuralFlashings.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-mono uppercase tracking-wider text-warning font-bold">
                          Unassigned Flashings ({missingStructuralFlashings.length})
                        </div>
                        <div className="space-y-1">
                          {missingStructuralFlashings.slice(0, 6).map((line) => (
                            <div
                              key={line.lineId}
                              className="px-2.5 py-2 rounded-xl bg-raised border border-line flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <div className="font-bold text-ink line-clamp-2 leading-snug">{line.label}</div>
                                <div className="text-[11px] text-muted font-mono tabular-nums">
                                  {line.trueSlopeLengthM.toFixed(2)} m
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => setActiveFlashingLineId(line.lineId)}
                                className="px-2 py-1 rounded-lg bg-cobalt hover:bg-cobalt-hover text-white text-[11px] font-bold cursor-pointer shrink-0"
                              >
                                Assign
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </motion.aside>
            </AnimatePresence>

            {isMeasureInspectorOpen && (
              <ExactRoofingInspectorDrawer
                {...desktopInspectorProps}
                isOpen={true}
                onClose={() => setIsMeasureInspectorOpen(false)}
              />
            )}

            <div className="lg:hidden contents">
              <ExactRoofingInspectorDrawer
                {...desktopInspectorProps}
                isOpen={isInspectorOpen}
                onClose={() => setIsInspectorOpen(false)}
              />
            </div>
          </>
        ) : (
          <ExactRoofingInspectorDrawer
            {...desktopInspectorProps}
            isOpen={isInspectorOpen}
            onClose={() => setIsInspectorOpen(false)}
          />
        )}
      </div>

      {/* Set Pitch Modal */}
      <DefinePlaneModal
        edge={selectedEdgeForPlane}
        outlineEdges={
          selectedEdgeForPlane ? findLevelForEdge(selectedEdgeForPlane.id).outline.edges : undefined
        }
        existingPlane={
          selectedEdgeForPlane
            ? planes.find((p) => p.eaveEdgeId === selectedEdgeForPlane.id) || null
            : null
        }
        existingPlanes={planes}
        selectedEdgeIds={selectedEdgeIds}
        isOpen={!!selectedEdgeForPlane}
        onClose={() => setSelectedEdgeForPlane(null)}
        onClassifyEdge={handleClassifyEdge}
        onBatchClassifyEdges={handleBatchEdgeType}
        onBatchUpdateEdges={handleBatchDefineEdges}
        onSavePlane={handleSavePlane}
        onAssignFlashing={(edge) => setActiveFlashingLineId(edge.id)}
      />

      {/* Import Outline Modal */}
      <ImportOutlineModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        onImportOutline={handleImportOutline}
      />

      {/* Plan Triage Modal */}
      <PlanTriageModal
        isOpen={isPlanTriageOpen}
        onClose={() => setIsPlanTriageOpen(false)}
        project={project}
        onConfirmImport={(imported, intent, opts) =>
          handleConfirmPlanTriageImport(imported, intent, opts)
        }
      />

      {/* LINZ Aerial Intelligence Modal */}
      <LinzAerialModal
        isOpen={isAerialModalOpen}
        onClose={() => setIsAerialModalOpen(false)}
        project={project}
        actorId={supabaseUser?.id || profile?.id}
        actorName={profile?.full_name || activeMemberName}
        onCacheProjectGeocode={(geocode) => {
          if (project && onUpdateProject) {
            onUpdateProject({
              ...project,
              aerialGeocode: geocode
            });
          }
        }}
        onConfirmImport={(imported, intent, opts) =>
          handleConfirmAerialImport(imported, intent, opts)
        }
      />

      {renderPlanOverwriteGuardModal()}

      {/* AI Copilot Modal */}
      <RoofingAiCopilotModal
        isOpen={isAiCopilotOpen}
        onClose={() => setIsAiCopilotOpen(false)}
        outline={outline}
        skeleton={skeleton}
        planes={planes}
        layout={layoutResult}
        onApplyGeneratedRoof={handleApplyAiRoof}
        onUndoAppliedRoof={handleUndo}
        projectTitle={project?.title || 'Profiled Metal Roof'}
      />

      {/* Stage Assistant Drawer */}
      <ExactRoofingAiDrawer
        isOpen={isAiDrawerOpen}
        onClose={() => setIsAiDrawerOpen(false)}
        lifecycleStage={lifecycleStage}
        measureLocked={measureLocked}
        projectTitle={project?.title || 'Profiled Metal Roof'}
        profileName={project?.profile}
        windZone={project?.windZone}
        planes={planes}
        levels={levels}
        selectedPlane={selectedPlane}
        assets={assets}
        pitchBreaks={pitchBreaks}
        sheetSpec={sheetSpec}
        assignableLines={assignableLines}
        flashingAssignments={flashingAssignments}
        flashingCount={flashingAssignments.length}
        unassignedLineCount={unassignedLineCount}
        layout={layoutResult}
        roofingPacks={roofingPacks}
        completedPlaneIds={installProgress.completedPlaneIds}
        wallPlan={wallPlan}
        completenessReport={completenessReport}
        orderPack={liveOrderPack}
        onApplyScannedRoof={handleApplyAiRoof}
        onApplyDeterministicPatches={handleApplyDeterministicPatches}
        onUndoAiChange={handleUndo}
        onJumpToCompletenessIssue={handleJumpToCompletenessIssue}
        onOpenWallPlan={() => {
          setWallSubView('plan');
          setActiveTab('wall_plan');
        }}
        onExecuteAction={handleExecuteAiAction}
        onOpenFullCopilot={() => setIsAiCopilotOpen(true)}
      />

      {/* Flashing Line Picker & Drawing Suite Launcher */}
      <FlashingAssignmentModal
        isOpen={!!activeFlashingLine}
        line={activeFlashingLine}
        existingAssignment={flashingAssignments.find(
          (a) => a.lineId === activeFlashingLine?.lineId
        )}
        libraryProfiles={libraryProfiles}
        project={project}
        flashingRuleSet={effectiveRuleSet}
        flashingRuleContext={flashingRuleContext}
        onClose={() => setActiveFlashingLineId(null)}
        onOpenDrawingSuite={(line, seedProfileId = null) => {
          setActiveFlashingLineId(null);
          setDrawingSuiteSession({
            line,
            seedProfileId,
            key: Date.now()
          });
        }}
        onSaveAssignment={handleSaveFlashingAssignment}
        onRemoveAssignment={handleRemoveFlashingAssignment}
      />

      {/* Combined BOM Hub: Orders, Order Pack, CNC Queue & Quote Pricing */}
      <ExactRoofingOrderModal
        isOpen={isOrderModalOpen}
        onClose={() => {
          setIsOrderModalOpen(false);
          setOrderModalTab(undefined);
        }}
        project={project}
        quotes={projectScopedQuotes}
        activeQuote={activeQuote}
        lifecycleStage={lifecycleStage}
        measureLocked={measureLocked}
        activeMemberName={activeMemberName}
        assignableLines={isUsingFrozenMeasured ? installAssignableLines : assignableLines}
        assignments={isUsingFrozenMeasured ? installAssignments : flashingAssignments}
        libraryProfiles={libraryProfiles}
        layout={isUsingFrozenMeasured ? installLayout : layoutResult}
        bom={isUsingFrozenMeasured ? installBom : roofBom}
        packs={activePackList}
        planes={isUsingFrozenMeasured ? installPlanes : planes}
        levels={isUsingFrozenMeasured ? installLevels : levels}
        assets={isUsingFrozenMeasured ? installAssets : assets}
        wallPlan={isUsingFrozenMeasured ? installWallPlan : wallPlan}
        completenessReport={completenessReport}
        areaSanity={areaSanity}
        orderPack={
          installGateBlocked
            ? null
            : isUsingFrozenMeasured
            ? installOrderPack
            : liveOrderPack
        }
        flashingRuleSet={effectiveRuleSet}
        flashingRuleContext={flashingRuleContext}
        staleFlashingReport={staleFlashingReport}
        onSyncStaleFlashings={handleSyncStaleFlashings}
        sheetOrderMode={sheetOrderMode}
        onChangeSheetOrderMode={
          measureLocked || lifecycleStage === 'installing'
            ? undefined
            : handleChangeSheetOrderMode
        }
        sheetOrderComparison={sheetOrderComparison}
        initialModalTab={orderModalTab}
        onSelectLineToAssign={(line) => {
          if (!isReadOnlyGeometry) setActiveFlashingLineId(line.lineId);
        }}
        onRemoveAssignment={handleRemoveFlashingAssignment}
        onMarkOrdered={({ workshop, crm }) => {
          setFlashingAssignments((prev) =>
            prev.map((a) => ({
              ...a,
              orderedToWorkshop: workshop ? true : a.orderedToWorkshop,
              orderedToCrm: crm ? true : a.orderedToCrm
            }))
          );
        }}
        onUpdateProject={onUpdateProject}
        onPushBomToQuote={onPushBomToQuote ? handlePushOrderModalToQuote : undefined}
        onOpenFlashingOrders={() => {
          setIsOrderModalOpen(false);
          setFlashingWorkshopView('orders');
          setActiveTab('flashing_workshop');
          onOpenFlashingOrders?.();
        }}
      />

      {/* Integrated Flashing Drawing Suite Overlay */}
      {drawingSuiteSession && (
        <FlashingDesigner
          key={drawingSuiteSession.key}
          project={designerProject}
          activeMemberName={activeMemberName}
          initialProfileId={drawingSuiteSession.seedProfileId}
          onUpdateProject={(updated) => {
            if (project && onUpdateProject) {
              onUpdateProject(updated);
            }
          }}
          onSaveToLibrary={(prof) => {
            const res = saveProfileToSharedFlashingLibrary(prof);
            setLibraryVersion((v) => v + 1);
            return res === 'storage-error' ? 'storage-error' : 'saved';
          }}
          assignmentContext={{
            lineLabel: drawingSuiteSession.line.label,
            flashingKindLabel: getFlashingKindDisplayLabel(
              drawingSuiteSession.line.flashingKind
            ),
            trueSlopeLengthM: drawingSuiteSession.line.trueSlopeLengthM,
            defaultCategory: drawingSuiteSession.line.suggestedCategory,
            defaultName: `${drawingSuiteSession.line.label} Flashing`
          }}
          onAssignProfile={handleAssignFromDrawingSuite}
          onClose={() => setDrawingSuiteSession(null)}
        />
      )}

      {/* Confirm Overwriting Existing Roof Footprint from Wall Plan */}
      {pendingWallPlanForRoof && (
        <div
          className="fixed inset-0 z-50 bg-ink/40  flex items-center justify-center p-4"
          onClick={() => setPendingWallPlanForRoof(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-surface border border-line rounded-xl p-5 space-y-4 shadow-none text-ink"
          >
            <div className="space-y-1">
              <div className="text-xs font-bold uppercase tracking-wider text-cobalt">
                Update Footprint from Wall Plan
              </div>
              <h3 className="text-base font-bold text-ink">
                Replace {focusedLevel.code} roof outline?
              </h3>
              <p className="text-xs text-ink-2 leading-relaxed">
                {focusedLevel.code} already has a roof footprint ({focusedLevel.outline.points.length} vertices). Continuing replaces {focusedLevel.code}&apos;s outline with the wall plan boundary ({pendingWallPlanForRoof.facets.length} faces) in site metres and clears stale skeleton lines so you can classify eaves cleanly.
              </p>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingWallPlanForRoof(null)}
                className="px-3.5 py-2 rounded-xl bg-raised hover:bg-sunken text-ink text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => applyRoofFromWallPlan(pendingWallPlanForRoof)}
                className="px-4 py-2 rounded-xl bg-cobalt hover:bg-cobalt-hover text-white text-xs font-bold cursor-pointer"
              >
                Replace Roof Footprint
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Pre-Lock Takeoff Completeness Review Gate */}
      {isMeasureLockGateOpen && (
        <div
          className="fixed inset-0 z-50 bg-ink/40  flex items-center justify-center p-4"
          onClick={() => setIsMeasureLockGateOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-lg bg-surface rounded-xl p-5 space-y-4 shadow-none text-ink border ${
              completenessReport.blockersCount > 0 ? 'border-danger/30' : 'border-warning/30'
            }`}
          >
            <div className="space-y-1">
              <div
                className={`text-xs font-bold uppercase tracking-wider ${
                  completenessReport.blockersCount > 0 ? 'text-danger' : 'text-warning'
                }`}
              >
                {completenessReport.blockersCount > 0
                  ? 'Pre-Lock Completeness Gate · Blocked'
                  : 'Pre-Lock Completeness Check · Warnings Only'}
              </div>
              <h3 className="text-base font-bold text-ink">
                {completenessReport.blockersCount > 0
                  ? `${completenessReport.blockersCount} blocker(s) must be resolved before locking measure`
                  : `${completenessReport.warningsCount} optional warning(s) detected`}
              </h3>
              <p className="text-xs text-ink-2">
                {completenessReport.blockersCount > 0
                  ? 'Return wall faces, critical flashings (ridge/hip/valley/barge/apron), roof face pitch/run, and penetrations must be valid before issuing an Order Pack.'
                  : 'No structural blockers remain. Review non-critical warnings or lock measure now to emit the frozen Order Pack.'}
              </p>
            </div>

            <div className="flex flex-wrap gap-1.5 text-[11px] font-bold">
              {completenessReport.undetailedReturnsCount > 0 && (
                <span className="px-2.5 py-1 rounded-lg bg-danger-tint border border-danger/30 text-danger">
                  {completenessReport.undetailedReturnsCount} Undetailed Returns (Blocker)
                </span>
              )}
              {completenessReport.unassignedFlashingsCount > 0 && (
                <span className="px-2.5 py-1 rounded-lg bg-danger-tint border border-danger/30 text-danger">
                  {completenessReport.unassignedFlashingsCount} Unassigned Flashings (Blocker)
                </span>
              )}
              {completenessReport.incompletePlanesCount > 0 && (
                <span className="px-2.5 py-1 rounded-lg bg-danger-tint border border-danger/30 text-danger">
                  {completenessReport.incompletePlanesCount} Incomplete Roof Faces (Blocker)
                </span>
              )}
              {completenessReport.incompletePenetrationsCount > 0 && (
                <span className="px-2.5 py-1 rounded-lg bg-danger-tint border border-danger/30 text-danger">
                  {completenessReport.incompletePenetrationsCount} Incomplete Penetrations (Blocker)
                </span>
              )}
              {completenessReport.warningsCount > 0 && (
                <span className="px-2.5 py-1 rounded-lg bg-warning-tint border border-warning/30 text-warning">
                  {completenessReport.warningsCount} Warnings
                </span>
              )}
            </div>

            <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
              {completenessReport.issues.map((issue) => (
                <div
                  key={issue.id}
                  className={`p-2.5 rounded-xl bg-paper flex items-center justify-between gap-2 text-xs border ${
                    issue.severity === 'blocker' ? 'border-danger/30' : 'border-warning/30'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-bold text-ink flex items-center gap-1.5 truncate">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[11px] font-bold uppercase shrink-0 ${
                          issue.severity === 'blocker'
                            ? 'bg-cobalt text-white'
                            : 'bg-warning-tint text-warning'
                        }`}
                      >
                        {issue.severity}
                      </span>
                      <span className="truncate">{issue.title}</span>
                    </div>
                    <div className="text-[11px] text-muted truncate">{issue.detail}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleJumpToCompletenessIssue(issue)}
                    className="px-3 py-1 rounded-lg bg-cobalt hover:bg-cobalt-hover text-white text-[11px] font-bold cursor-pointer shrink-0"
                  >
                    Fix
                  </button>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1 border-t border-line">
              <button
                type="button"
                onClick={() => setIsMeasureLockGateOpen(false)}
                className="px-3.5 py-2 rounded-xl bg-raised hover:bg-sunken text-ink text-xs font-bold cursor-pointer"
              >
                Keep Reviewing
              </button>
              <button
                type="button"
                disabled={!completenessReport.canLockMeasure || !areaSanity.ok}
                onClick={() => void handleConfirmLockMeasure()}
                className="px-4 py-2 rounded-xl bg-cobalt hover:bg-cobalt-hover disabled:bg-raised disabled:text-muted disabled:cursor-not-allowed text-white text-xs font-bold cursor-pointer"
              >
                {completenessReport.canLockMeasure && areaSanity.ok
                  ? 'Lock with Warnings & Emit Order Pack'
                  : `Resolve ${Math.max(1, completenessReport.blockersCount)} Blocker(s) First`}
              </button>
            </div>
          </div>
        </div>
      )}

      {lifecycleStage !== 'installing' && !measureLocked && (
        <FlashingRulesModal
          isOpen={isFlashingRulesModalOpen}
          ruleSet={ruleSet}
          readOnly={isReadOnlyGeometry}
          onClose={() => setIsFlashingRulesModalOpen(false)}
          onSaveRuleSet={(next) => {
            const saved = saveFlashingRuleSet(next);
            setRuleSet(saved);
            triggerNotice(`✓ Saved ${saved.rules.length} flashing rules (v${saved.version})`);
          }}
          onResetSeeds={() => {
            const reset = resetFlashingRuleSetToSeeds();
            setRuleSet(reset);
            triggerNotice('Restored default flashing seed rules');
            return reset;
          }}
          onReapplyFlashings={(next) => handleAssignStandardFlashings(next)}
        />
      )}
    </div>
  );
};
