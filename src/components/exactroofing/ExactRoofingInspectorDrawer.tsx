import React from 'react';
import { FACE_PALETTE, FACE_SWATCH_PX, faceHexFor, formatAngleDeg, formatLengthM } from '../../ui/measureFormat';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  EdgeType,
  EaveHeightConstraintConflict,
  FlashingRebuildConflict,
  FlashingRuleSet,
  PitchRuleConflict,
  RoofPlane,
  RoofOutline,
  RoofLevel,
  RoofProfileFamily,
  LayoutResult,
  RoofAsset,
  PitchBreakLine,
  AssignableRoofLine,
  RoofFlashingAssignment,
  RoofLifecycleStage,
  SkeletonLine,
  SkeletonLineType,
  TakeoffCompletenessIssue,
  TakeoffCompletenessReport,
  VentedRidgeOption,
  WallCladdingType,
  WallFacet,
  WallFacetKind,
  WallFilterMode,
  WallHeightSource,
  WallPlan,
  WindZoneCode
} from '../../types/exactRoofing';
import { resolveMatchingFlashingRule, StaleFlashingReport } from '../../utils/flashingRules';
import {
  X,
  Sliders,
  Sparkles,
  ArrowRight,
  FileSpreadsheet,
  Trash2,
  PenTool,
  ShoppingCart,
  Check,
  Layers,
  Link2,
  Plus,
  Building2,
  AlertTriangle,
  RefreshCw,
  Undo2
} from 'lucide-react';
import { useDeviceDetection } from '../../hooks/useDeviceDetection';
import {
  entitySelectVariants,
  inspectorDrawerVariants,
  inspectorMobileSheetVariants,
  jobBackdropVariants
} from '../../ui/motion';
import {
  computeAssetPlacementMetrics,
  computeGableDormerGeometry,
  getDefaultEdgeSetbackM,
  getPinnedEdgeHeightM,
  getRoofEdgeTypeMeta,
  getSkeletonLineTypeMeta,
  isEdgeEaveHeightPinned,
  isEdgeWallEnabled,
  isGableEdgeType,
  repositionAssetToPlane,
  ROOF_LINE_TYPE_CATALOG,
  updateAssetFromPlacement,
  dist
} from '../../utils/exactRoofingEngine';
import {
  buildWallOpeningsSchedule,
  clampWallOpeningToFacet,
  clampWallRegionToFacet,
  computeWallFacetMetrics,
  computeWallTakeoffSummary,
  createHorizontalBandSplit,
  createHorizontalDadoSplit,
  createVerticalBaySplit,
  findOpeningOverlaps,
  fitWallFacetTopToRoof,
  getFacetPrimaryDisplayCladding,
  getWallCladdingMeta,
  getWallFacetKind,
  getWallFacetKindMeta,
  isWallFacetUndetailed,
  resolveRoofTopForWallFacet,
  updateWallFacetKind,
  WALL_CLADDING_OPTIONS,
  WALL_FACET_KIND_OPTIONS
} from '../../utils/wallCladdingEngine';
import { getFlashingKindDisplayLabel } from '../../utils/exactRoofingFlashingBridge';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  embeddedInRightPanel?: boolean;
  selectedPlane: RoofPlane | null;
  selectedAsset?: RoofAsset | null;
  selectedPitchBreak?: PitchBreakLine | null;
  outline?: RoofOutline;
  levels?: RoofLevel[];
  activeLevelId?: string;
  onSelectLevel?: (levelId: string) => void;
  onAddLevel?: () => void;
  onUpdateLevelHeight?: (levelId: string, heightM: number) => void;
  onDeleteLevel?: (levelId: string) => void;
  planes: RoofPlane[];
  assets?: RoofAsset[];
  pitchBreaks?: PitchBreakLine[];
  layout: LayoutResult | null;
  startPlaneId: string | null;
  onSetStartPlane: (planeId: string) => void;
  onUpdatePlanePitch: (planeId: string, pitchDeg: number) => void;
  onUpdatePlaneDirection: (planeId: string, direction: 'left' | 'right') => void;
  onUpdatePlaneOrderedSheetLength?: (planeId: string, lengthM: number | undefined) => void;
  onUpdatePlaneEaveHeight?: (planeId: string, heightM: number | null) => void;
  onUpdateEdgeEaveHeight?: (edgeId: string, heightM: number | null) => void;
  onApplyEaveHeightToFace?: (targetEdgeOrPlaneId: string, heightM: number) => void;
  onApplyEaveHeightToLevel?: (levelIdOrEdgeId: string, heightM: number) => void;
  eaveHeightConflicts?: EaveHeightConstraintConflict[];
  onUpdateEdgeLength?: (edgeId: string, lengthM: number) => void;
  onUpdateEdgeWall?: (edgeId: string, updates: { hasWall?: boolean; eaveSetbackM?: number }) => void;
  onToggleEdgeGable?: (edgeId: string, forceMode?: 'hipped' | 'gable') => void;
  onSetEdgeMode?: (edgeId: string, mode: 'hipped' | 'gable' | 'wall' | 'apron' | 'ridge') => void;
  onApplyRoofStylePreset?: (mode: 'hipped' | 'gable' | 'mono') => void;
  skeleton?: SkeletonLine[];
  isFacesDirty?: boolean;
  onDeletePlane?: (planeId: string) => void;
  onDeletePlanes?: (planeIds: string[]) => void;
  onBuildFacesFromClassification?: () => void;
  onSelectPlane: (planeId: string | null) => void;
  onSelectAsset?: (assetId: string | null) => void;
  onUpdateAsset?: (asset: RoofAsset) => void;
  onDeleteAsset?: (assetId: string) => void;
  onSelectPitchBreak?: (pbId: string | null) => void;
  onUpdatePitchBreak?: (pb: PitchBreakLine) => void;
  onDeletePitchBreak?: (pbId: string) => void;
  onOpenCutList?: () => void;
  onOpenAiCopilot?: () => void;
  assignableLines?: AssignableRoofLine[];
  flashingAssignments?: RoofFlashingAssignment[];
  onSelectLineForFlashing?: (lineId: string) => void;
  onOpenOrderModal?: () => void;
  lifecycleStage?: RoofLifecycleStage;
  readOnlyGeometry?: boolean;
  wallPlan?: WallPlan | null;
  selectedWallFacetId?: string | null;
  onSelectWallFacet?: (facetId: string | null) => void;
  onOpenWallElevation?: (facetId: string) => void;
  onUpdateWallFacet?: (facet: WallFacet) => void;
  onBuildWallFaces?: () => void;
  wallFilterMode?: WallFilterMode;
  onChangeWallFilterMode?: (mode: WallFilterMode) => void;
  completenessReport?: TakeoffCompletenessReport;
  onJumpToCompletenessIssue?: (issue: TakeoffCompletenessIssue) => void;
  selectedPlaneIds?: string[];
  onChangeSelectedPlaneIds?: (ids: string[]) => void;
  selectedEdgeIds?: string[];
  onChangeSelectedEdgeIds?: (ids: string[]) => void;
  selectedSkeletonLineIds?: string[];
  onChangeSelectedSkeletonLineIds?: (ids: string[]) => void;
  selectedWallFacetIds?: string[];
  onChangeSelectedWallFacetIds?: (ids: string[]) => void;
  onBatchPlanePitch?: (ids: string[], pitchDeg: number) => void;
  onBatchPlaneDirection?: (ids: string[], dir: 'left' | 'right') => void;
  onBatchPlaneOrderedSheetLength?: (ids: string[], lenM: number | undefined) => void;
  onBatchPlaneEaveHeight?: (ids: string[], zM: number | null) => void;
  onBatchEdgeType?: (ids: string[], edgeType: EdgeType) => void;
  onBatchEdgeWall?: (ids: string[], updates: { hasWall?: boolean; eaveSetbackM?: number }) => void;
  onBatchEdgeHeight?: (ids: string[], zM: number | null) => void;
  onBatchSkeletonLineType?: (ids: string[], lineType: SkeletonLineType) => void;
  onBatchWallUpdate?: (
    facetIds: string[],
    patch: {
      claddingType?: WallCladdingType;
      kind?: WallFacetKind;
      heightM?: number;
      heightSource?: WallHeightSource;
    }
  ) => void;
  onUndo?: () => void;
  canUndo?: boolean;
  windZoneCode?: WindZoneCode;
  roofProfileFamily?: Exclude<RoofProfileFamily, '*'>;
  ventedRidge?: VentedRidgeOption;
  flashingRuleSet?: FlashingRuleSet;
  staleFlashingReport?: StaleFlashingReport;
  flashingConflicts?: FlashingRebuildConflict[];
  pitchConflicts?: PitchRuleConflict[];
  onDismissFlashingConflict?: (lineId: string) => void;
  onKeepFlashingConflictOverride?: (lineId: string) => void;
  onRebuildFlashingFromRule?: (lineId: string) => void;
  onSyncStaleFlashings?: () => void;
  onChangeWindZoneCode?: (wz: WindZoneCode) => void;
  onChangeRoofProfileFamily?: (pf: Exclude<RoofProfileFamily, '*'>) => void;
  onChangeVentedRidge?: (vr: VentedRidgeOption) => void;
  onOpenFlashingRules?: () => void;
  recomputeSeq?: number;
}

export const ExactRoofingInspectorDrawer: React.FC<Props> = ({
  isOpen,
  onClose,
  embeddedInRightPanel = false,
  selectedPlane,
  selectedAsset,
  selectedPitchBreak,
  outline,
  levels = [],
  activeLevelId = 'level-1',
  onSelectLevel,
  onAddLevel,
  onUpdateLevelHeight,
  onDeleteLevel,
  planes,
  assets = [],
  pitchBreaks = [],
  layout,
  startPlaneId,
  onSetStartPlane,
  onUpdatePlanePitch,
  onUpdatePlaneDirection,
  onUpdatePlaneOrderedSheetLength,
  onUpdatePlaneEaveHeight,
  onUpdateEdgeEaveHeight,
  onApplyEaveHeightToFace,
  onApplyEaveHeightToLevel,
  eaveHeightConflicts = [],
  onUpdateEdgeLength,
  onUpdateEdgeWall,
  onToggleEdgeGable,
  onSetEdgeMode,
  onApplyRoofStylePreset,
  skeleton = [],
  isFacesDirty = false,
  onDeletePlane,
  onDeletePlanes,
  onBuildFacesFromClassification,
  onSelectPlane,
  onSelectAsset,
  onUpdateAsset,
  onDeleteAsset,
  onSelectPitchBreak,
  onUpdatePitchBreak,
  onDeletePitchBreak,
  onOpenCutList,
  onOpenAiCopilot,
  assignableLines = [],
  flashingAssignments = [],
  onSelectLineForFlashing,
  onOpenOrderModal,
  lifecycleStage = 'measuring',
  readOnlyGeometry = false,
  wallPlan,
  selectedWallFacetId,
  onSelectWallFacet,
  onOpenWallElevation,
  onUpdateWallFacet,
  onBuildWallFaces,
  wallFilterMode: propWallFilterMode,
  onChangeWallFilterMode,
  completenessReport,
  onJumpToCompletenessIssue,
  selectedPlaneIds = [],
  onChangeSelectedPlaneIds,
  selectedEdgeIds = [],
  onChangeSelectedEdgeIds,
  selectedSkeletonLineIds = [],
  onChangeSelectedSkeletonLineIds,
  selectedWallFacetIds = [],
  onChangeSelectedWallFacetIds,
  onBatchPlanePitch,
  onBatchPlaneDirection,
  onBatchPlaneOrderedSheetLength,
  onBatchPlaneEaveHeight,
  onBatchEdgeType,
  onBatchEdgeWall,
  onBatchEdgeHeight,
  onBatchSkeletonLineType,
  onBatchWallUpdate,
  onUndo,
  canUndo = false,
  windZoneCode = 'M',
  roofProfileFamily = 'corrugate',
  ventedRidge = 'none',
  flashingRuleSet,
  staleFlashingReport,
  flashingConflicts = [],
  pitchConflicts = [],
  onDismissFlashingConflict,
  onKeepFlashingConflictOverride,
  onRebuildFlashingFromRule,
  onSyncStaleFlashings,
  onChangeWindZoneCode,
  onChangeRoofProfileFamily,
  onChangeVentedRidge,
  onOpenFlashingRules,
  recomputeSeq = 0
}) => {
  const { isMobile } = useDeviceDetection();
  const reduced = useReducedMotion();
  const isInstalling = lifecycleStage === 'installing';
  const isLockedView = readOnlyGeometry || isInstalling;

  const [localWallFilter, setLocalWallFilter] = React.useState<WallFilterMode>('all');
  const wallFilterMode = propWallFilterMode ?? localWallFilter;
  const setWallFilterMode = (mode: WallFilterMode) => {
    setLocalWallFilter(mode);
    onChangeWallFilterMode?.(mode);
  };

  const wallFacets = wallPlan?.facets || [];
  const selectedWallFacet = React.useMemo(
    () => wallFacets.find((f) => f.id === selectedWallFacetId) || null,
    [wallFacets, selectedWallFacetId]
  );
  const wallSummary = React.useMemo(
    () => computeWallTakeoffSummary(wallFacets),
    [wallFacets]
  );
  const openingsSchedule = React.useMemo(
    () => buildWallOpeningsSchedule(wallFacets),
    [wallFacets]
  );
  const returnFacetIdSet = React.useMemo(
    () => new Set(wallSummary.returnFacetIds),
    [wallSummary.returnFacetIds]
  );
  const filteredWallFacets = React.useMemo(() => {
    if (wallFilterMode === 'undetailed') {
      return wallFacets.filter((f) => isWallFacetUndetailed(f));
    }
    if (wallFilterMode === 'returns') {
      return wallFacets.filter((f) => returnFacetIdSet.has(f.id));
    }
    if (wallFilterMode === 'parapets') {
      return wallFacets.filter((f) => getWallFacetKind(f) === 'parapet');
    }
    if (wallFilterMode === 'secondary') {
      return wallFacets.filter((f) => getWallFacetKind(f) === 'secondary');
    }
    if (wallFilterMode === 'wings') {
      return wallFacets.filter((f) => getWallFacetKind(f) === 'wing' || Boolean(f.isSpur));
    }
    return wallFacets;
  }, [wallFacets, wallFilterMode, returnFacetIdSet]);

  const [sheetLenDraftMm, setSheetLenDraftMm] = React.useState<string>('');
  React.useEffect(() => {
    if (!selectedPlane) {
      setSheetLenDraftMm('');
      return;
    }
    const curM = selectedPlane.orderedSheetLengthM ?? selectedPlane.slopeLength ?? 0;
    setSheetLenDraftMm(curM > 0 ? String(Math.round(curM * 1000)) : '');
  }, [selectedPlane?.id, selectedPlane?.orderedSheetLengthM, selectedPlane?.slopeLength]);

  const commitSheetLenDraft = () => {
    if (!selectedPlane || !onUpdatePlaneOrderedSheetLength) return;
    const raw = sheetLenDraftMm.trim();
    if (!raw) {
      onUpdatePlaneOrderedSheetLength(selectedPlane.id, undefined);
      return;
    }
    const parsed = parseFloat(raw);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      const curM = selectedPlane.orderedSheetLengthM ?? selectedPlane.slopeLength ?? 0;
      setSheetLenDraftMm(curM > 0 ? String(Math.round(curM * 1000)) : '');
      return;
    }
    const lengthM =
      parsed >= 100
        ? +(Math.round(parsed) / 1000).toFixed(3)
        : parsed >= 0.3 && parsed <= 40
        ? +parsed.toFixed(3)
        : 0;
    if (lengthM < 0.3 || lengthM > 40) return;

    const modeledMm = Math.round((selectedPlane.slopeLength || 0) * 1000);
    const nextMm = Math.round(lengthM * 1000);
    if (modeledMm > 0 && nextMm === modeledMm) {
      onUpdatePlaneOrderedSheetLength(selectedPlane.id, undefined);
    } else {
      onUpdatePlaneOrderedSheetLength(selectedPlane.id, +(nextMm / 1000).toFixed(3));
    }
    setSheetLenDraftMm(String(nextMm));
  };

  const [batchSheetMm, setBatchSheetMm] = React.useState<string>('');
  const [batchPlaneZ, setBatchPlaneZ] = React.useState<string>('2.7');
  const [batchEdgeZ, setBatchEdgeZ] = React.useState<string>('2.7');
  const [batchWallH, setBatchWallH] = React.useState<string>('2.7');
  const [batchPitchDraft, setBatchPitchDraft] = React.useState<number>(22.5);

  const focusedFieldRef = React.useRef<string | null>(null);
  const [planeEaveLenDraft, setPlaneEaveLenDraft] = React.useState<string>('');
  const [planeEaveZDraft, setPlaneEaveZDraft] = React.useState<string>('');
  const [planeSetbackDraft, setPlaneSetbackDraft] = React.useState<string>('');
  const [parapetHDraft, setParapetHDraft] = React.useState<string>('');
  const [wallHDraft, setWallHDraft] = React.useState<string>('');
  const [levelZDrafts, setLevelZDrafts] = React.useState<Record<string, string>>({});

  const selectedPlanesList = React.useMemo(
    () => planes.filter((p) => selectedPlaneIds.includes(p.id)),
    [planes, selectedPlaneIds]
  );

  React.useEffect(() => {
    if (selectedPlanesList.length === 0) return;
    const pitches = new Set(selectedPlanesList.map((p) => p.pitchDeg));
    setBatchPitchDraft(pitches.size === 1 ? selectedPlanesList[0].pitchDeg : selectedPlanesList[0].pitchDeg);
  }, [selectedPlaneIds.join(','), planes]);

  const currentPlaneEaveLen = selectedPlane
    ? +(
        selectedPlane.eaveWidthM ??
        (selectedPlane.planPolygon[1]
          ? dist(selectedPlane.planPolygon[0], selectedPlane.planPolygon[1])
          : 10)
      ).toFixed(2)
    : 0;
  const currentPlaneEaveZ = selectedPlane ? +(selectedPlane.eaveHeightM ?? 2.7).toFixed(2) : 2.7;

  React.useEffect(() => {
    if (!selectedPlane) return;
    if (focusedFieldRef.current !== 'planeEaveLen') {
      setPlaneEaveLenDraft(String(currentPlaneEaveLen));
    }
    if (focusedFieldRef.current !== 'planeEaveZ') {
      setPlaneEaveZDraft(String(currentPlaneEaveZ));
    }
    if (focusedFieldRef.current !== 'planeSetback') {
      const owningOutline =
        levels.find((l) => l.id === (selectedPlane.levelId || activeLevelId))?.outline || outline;
      const edgeObj = owningOutline?.edges.find((e) => e.id === selectedPlane.eaveEdgeId);
      setPlaneSetbackDraft(String(edgeObj ? getDefaultEdgeSetbackM(edgeObj) : 0.45));
    }
  }, [selectedPlane?.id, currentPlaneEaveLen, currentPlaneEaveZ, levels, outline, activeLevelId]);

  React.useEffect(() => {
    if (!selectedWallFacet) return;
    if (focusedFieldRef.current !== 'parapetH') {
      setParapetHDraft(String(+selectedWallFacet.heightM.toFixed(2)));
    }
    if (focusedFieldRef.current !== 'wallH') {
      setWallHDraft(String(+selectedWallFacet.heightM.toFixed(2)));
    }
  }, [selectedWallFacet?.id, selectedWallFacet?.heightM]);

  React.useEffect(() => {
    setLevelZDrafts((prev) => {
      const next: Record<string, string> = {};
      levels.forEach((lvl) => {
        next[lvl.id] =
          focusedFieldRef.current === `lvlZ:${lvl.id}`
            ? prev[lvl.id] ?? String(+lvl.eaveHeightM.toFixed(2))
            : String(+lvl.eaveHeightM.toFixed(2));
      });
      return next;
    });
  }, [levels]);

  const allPlanEdges = React.useMemo(() => {
    const map = new Map<string, RoofOutline['edges'][number]>();
    (outline?.edges || []).forEach((e) => map.set(e.id, e));
    levels.forEach((lvl) => lvl.outline.edges.forEach((e) => map.set(e.id, e)));
    return Array.from(map.values());
  }, [outline, levels]);
  const selectedEdgesList = React.useMemo(
    () => allPlanEdges.filter((e) => selectedEdgeIds.includes(e.id)),
    [allPlanEdges, selectedEdgeIds]
  );
  const allSkeletonLines = React.useMemo(() => {
    const map = new Map<string, RoofLevel['skeleton'][number]>();
    levels.forEach((lvl) => lvl.skeleton.forEach((s) => map.set(s.id, s)));
    return Array.from(map.values());
  }, [levels]);
  const selectedSkeletonList = React.useMemo(
    () => allSkeletonLines.filter((s) => selectedSkeletonLineIds.includes(s.id)),
    [allSkeletonLines, selectedSkeletonLineIds]
  );
  const selectedWallFacetsList = React.useMemo(
    () => wallFacets.filter((f) => selectedWallFacetIds.includes(f.id)),
    [wallFacets, selectedWallFacetIds]
  );

  const hasMultiRoofOrWallSelection =
    !selectedAsset &&
    !selectedPitchBreak &&
    (selectedPlanesList.length >= 2 ||
      selectedEdgesList.length >= 2 ||
      selectedSkeletonList.length >= 2 ||
      selectedWallFacetsList.length >= 2);

  const selectionEntityKey = selectedAsset
    ? `asset:${selectedAsset.id}`
    : selectedPitchBreak
    ? `pb:${selectedPitchBreak.id}`
    : hasMultiRoofOrWallSelection
    ? `multi:${selectedPlaneIds.length}-${selectedEdgeIds.length}-${selectedSkeletonLineIds.length}-${selectedWallFacetIds.length}`
    : selectedPlane
    ? `plane:${selectedPlane.id}`
    : selectedWallFacetId
    ? `wall:${selectedWallFacetId}`
    : selectedEdgeIds.length === 1
    ? `edge:${selectedEdgeIds[0]}`
    : selectedSkeletonLineIds.length === 1
    ? `skel:${selectedSkeletonLineIds[0]}`
    : 'overview';

  const rxZones = selectedPlane
    ? (layout?.receivingZones || selectedPlane.receivingZones || []).filter(
        (z) => z.targetPlaneId === selectedPlane.id
      )
    : [];

  const isStart =
    selectedPlane?.id === startPlaneId ||
    selectedPlane?.id === layout?.startPlaneId ||
    selectedPlane?.isStartEdge;

  const clearMultiSelections = () => {
    onChangeSelectedPlaneIds?.([]);
    onChangeSelectedEdgeIds?.([]);
    onChangeSelectedSkeletonLineIds?.([]);
    onChangeSelectedWallFacetIds?.([]);
  };

  const focusedLevelPlanes = planes.filter((p) =>
    activeLevelId === 'all' ? true : (p.levelId || 'level-1') === activeLevelId
  );
  const focusedLevelEaveIds = (
    activeLevelId === 'all'
      ? allPlanEdges
      : levels.find((l) => l.id === activeLevelId)?.outline.edges || outline?.edges || []
  )
    .filter((e) => e.type === 'outline')
    .map((e) => e.id);
  const allEaveEdgeIds = allPlanEdges.filter((e) => e.type === 'outline').map((e) => e.id);
  const allUnclassifiedEdgeIds = allPlanEdges
    .filter((e) => e.type === 'unclassified')
    .map((e) => e.id);
  const allUndetailedWallIds = wallFacets
    .filter((f) => isWallFacetUndetailed(f))
    .map((f) => f.id);

  const totalMultiEntityCount =
    selectedPlanesList.length +
    selectedEdgesList.length +
    selectedSkeletonList.length +
    selectedWallFacetsList.length;

  const inspectorEntityTitle = React.useMemo(() => {
    if (hasMultiRoofOrWallSelection) {
      return `Batch (${totalMultiEntityCount} Selected)`;
    }
    if (selectedAsset) {
      return selectedAsset.label || `${selectedAsset.type.replace('_', ' ')}`;
    }
    if (selectedPitchBreak) {
      return 'Pitch Break Line';
    }
    if (selectedPlane) {
      return `Face ${selectedPlane.code} · ${selectedPlane.pitchDeg} °`;
    }
    if (selectedWallFacet) {
      return `Wall ${selectedWallFacet.code} · ${selectedWallFacet.lengthM.toFixed(1)} m`;
    }
    if (selectedEdgesList.length === 1) {
      const e = selectedEdgesList[0];
      const meta = getRoofEdgeTypeMeta(e.type);
      const len = dist(e.from, e.to).toFixed(1);
      return `${meta.label} · ${len} m`;
    }
    if (selectedSkeletonList.length === 1) {
      const s = selectedSkeletonList[0];
      const meta = getSkeletonLineTypeMeta(s.suggestedType);
      const len = dist(s.from, s.to).toFixed(1);
      return `${meta.label} · ${len} m`;
    }
    return 'Roof & Wall Overview';
  }, [
    hasMultiRoofOrWallSelection,
    totalMultiEntityCount,
    selectedAsset,
    selectedPitchBreak,
    selectedPlane,
    selectedWallFacet,
    selectedEdgesList,
    selectedSkeletonList
  ]);

  const inspectorBody = (
    <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3.5 space-y-3.5 text-xs font-sans">
      {recomputeSeq > 0 && (
        <div
          key={`recompute-${recomputeSeq}`}
          className="bench-settle-flash px-2.5 py-1 rounded-lg bg-success-tint border border-success/30 text-[11px] font-medium text-success flex items-center justify-between gap-2 tabular-nums"
        >
          <span>Model settled · Edges &amp; cuts synced</span>
          <span className="font-mono text-[11px] text-success">#{recomputeSeq}</span>
        </div>
      )}
      <motion.div
        key={selectionEntityKey}
        variants={entitySelectVariants}
        initial={reduced ? false : 'initial'}
        animate="animate"
        className="space-y-3.5"
      >
      {eaveHeightConflicts.length > 0 && (
        <div className="bg-danger-tint border border-danger/30 rounded-xl p-3 space-y-1.5">
          <div className="flex items-center gap-1.5 text-danger font-bold text-[11px]">
            <AlertTriangle className="w-3.5 h-3.5 text-danger shrink-0" />
            <span>
              Eave Pin Conflict{eaveHeightConflicts.length > 1 ? `s (${eaveHeightConflicts.length})` : ''}
            </span>
          </div>
          <p className="text-[11px] text-danger leading-snug">
            {eaveHeightConflicts[0].message}
          </p>
          {eaveHeightConflicts.length > 1 && (
            <div className="text-[11px] text-danger">
              +{eaveHeightConflicts.length - 1} more constraint mismatch{eaveHeightConflicts.length > 2 ? 'es' : ''}. Clear a pin or adjust pitch.
            </div>
          )}
        </div>
      )}
      {flashingConflicts.length > 0 && (
        <div className="bg-warning-tint border border-warning/30 rounded-xl p-3 space-y-2">
          <div className="flex items-center gap-1.5 text-warning font-bold text-[11px]">
            <AlertTriangle className="w-3.5 h-3.5 text-warning shrink-0" />
            <span>
              Flashing Rebuild Conflict{flashingConflicts.length > 1 ? `s (${flashingConflicts.length})` : ''}
            </span>
          </div>
          <div className="space-y-1.5">
            {flashingConflicts.slice(0, 4).map((fc) => (
              <div
                key={fc.id}
                className="p-2.5 rounded-xl bg-paper border border-warning/30 space-y-1.5"
              >
                <div className="text-[11px] text-warning leading-snug">{fc.message}</div>
                {fc.keptOverride && (
                  <div className="text-[11px] font-bold text-warning">
                    Kept override (excluded from BOM until reassigned or rebuilt)
                  </div>
                )}
                {!isLockedView && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    {fc.reason === 'role_changed_manual_override' && onRebuildFlashingFromRule && (
                      <button
                        type="button"
                        onClick={() => onRebuildFlashingFromRule(fc.lineId)}
                        className="min-h-[32px] px-2.5 py-1 rounded-lg bg-cobalt hover:bg-cobalt-hover text-white font-bold text-[11px] cursor-pointer"
                      >
                        Rebuild from rule
                      </button>
                    )}
                    {fc.reason !== 'orphaned_user_assignment' && onSelectLineForFlashing && (
                      <button
                        type="button"
                        onClick={() => onSelectLineForFlashing(fc.lineId)}
                        className="min-h-[32px] px-2.5 py-1 rounded-lg bg-cobalt hover:bg-cobalt-hover text-white font-bold text-[11px] cursor-pointer"
                      >
                        Reassign
                      </button>
                    )}
                    {!fc.keptOverride && onKeepFlashingConflictOverride && (
                      <button
                        type="button"
                        onClick={() => onKeepFlashingConflictOverride(fc.lineId)}
                        className="min-h-[32px] px-2.5 py-1 rounded-lg bg-raised hover:bg-sunken border border-line text-warning font-semibold text-[11px] cursor-pointer"
                      >
                        Keep override (excl. BOM)
                      </button>
                    )}
                    {onDismissFlashingConflict && (
                      <button
                        type="button"
                        onClick={() => onDismissFlashingConflict(fc.lineId)}
                        className="min-h-[32px] px-2.5 py-1 rounded-lg bg-raised hover:bg-danger-tint text-ink hover:text-danger font-semibold text-[11px] cursor-pointer"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
      {pitchConflicts.length > 0 && (
        <div className="bg-warning-tint border border-warning/30 rounded-xl p-3 space-y-1">
          <div className="flex items-center gap-1.5 text-warning font-bold text-[11px]">
            <AlertTriangle className="w-3.5 h-3.5 text-warning shrink-0" />
            <span>
              NZMRM Pitch Warning{pitchConflicts.length > 1 ? `s (${pitchConflicts.length})` : ''}
            </span>
          </div>
          <p className="text-[11px] text-warning leading-snug">
            {pitchConflicts[0].message}
          </p>
        </div>
      )}
      {hasMultiRoofOrWallSelection ? (() => {
        const distinctPitches = new Set(selectedPlanesList.map((p) => p.pitchDeg));
        const commonPitch =
          selectedPlanesList.length > 0 && distinctPitches.size === 1
            ? selectedPlanesList[0].pitchDeg
            : null;
        const distinctDirs = new Set(selectedPlanesList.map((p) => p.underlapSide));
        const commonDir =
          selectedPlanesList.length > 0 && distinctDirs.size === 1
            ? selectedPlanesList[0].underlapSide
            : null;

        const distinctEdgeTypes = new Set(selectedEdgesList.map((e) => e.type));
        const commonEdgeType =
          selectedEdgesList.length > 0 && distinctEdgeTypes.size === 1
            ? selectedEdgesList[0].type
            : null;
        const distinctEdgeWall = new Set(selectedEdgesList.map((e) => isEdgeWallEnabled(e)));
        const commonEdgeWall =
          selectedEdgesList.length > 0 && distinctEdgeWall.size === 1
            ? isEdgeWallEnabled(selectedEdgesList[0])
            : null;

        const distinctSkelTypes = new Set(selectedSkeletonList.map((s) => s.suggestedType));
        const commonSkelType =
          selectedSkeletonList.length > 0 && distinctSkelTypes.size === 1
            ? selectedSkeletonList[0].suggestedType
            : null;

        const distinctWallClad = new Set(selectedWallFacetsList.map((f) => f.claddingType));
        const commonWallClad =
          selectedWallFacetsList.length > 0 && distinctWallClad.size === 1
            ? selectedWallFacetsList[0].claddingType
            : null;
        const distinctWallKind = new Set(selectedWallFacetsList.map((f) => getWallFacetKind(f)));
        const commonWallKind =
          selectedWallFacetsList.length > 0 && distinctWallKind.size === 1
            ? getWallFacetKind(selectedWallFacetsList[0])
            : null;
        const distinctWallHeightSrc = new Set(
          selectedWallFacetsList.map((f) => f.heightSource || 'manual')
        );
        const commonWallHeightSrc =
          selectedWallFacetsList.length > 0 && distinctWallHeightSrc.size === 1
            ? selectedWallFacetsList[0].heightSource || 'manual'
            : null;

        return (
          <div className="space-y-3">
            {/* Multi-select header & quick presets */}
            <div className="bg-cobalt-tint border border-line-strong p-3.5 rounded-xl space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] font-mono uppercase tracking-wider text-cobalt font-bold">
                    Multi-Select Batch Edit
                  </div>
                  <div className="text-xs font-bold text-ink mt-0.5 tabular-nums">
                    {[
                      selectedPlanesList.length >= 2 ? `${selectedPlanesList.length} Faces` : null,
                      selectedEdgesList.length >= 2 ? `${selectedEdgesList.length} Edges` : null,
                      selectedSkeletonList.length >= 2 ? `${selectedSkeletonList.length} Lines` : null,
                      selectedWallFacetsList.length >= 2 ? `${selectedWallFacetsList.length} Walls` : null
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  {!isLockedView && canUndo && onUndo && (
                    <button
                      type="button"
                      onClick={onUndo}
                      className="px-2 py-1 rounded-lg bg-surface hover:bg-raised border border-line text-ink text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Undo2 className="w-3 h-3" />
                      <span>Undo</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={clearMultiSelections}
                    className="px-2 py-1 rounded-lg bg-surface hover:bg-raised border border-line text-cobalt text-[11px] font-bold cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap gap-1">
                {onChangeSelectedPlaneIds && focusedLevelPlanes.length >= 2 && (
                  <button
                    type="button"
                    onClick={() => onChangeSelectedPlaneIds(focusedLevelPlanes.map((p) => p.id))}
                    className="px-2 py-1 rounded-lg bg-paper hover:bg-raised border border-line text-ink-2 text-[11px] font-bold cursor-pointer whitespace-nowrap"
                  >
                    This Level Faces ({focusedLevelPlanes.length})
                  </button>
                )}
                {onChangeSelectedEdgeIds && activeLevelId !== 'all' && focusedLevelEaveIds.length >= 2 && (
                  <button
                    type="button"
                    onClick={() => onChangeSelectedEdgeIds(focusedLevelEaveIds)}
                    className="px-2 py-1 rounded-lg bg-paper hover:bg-raised border border-line text-success text-[11px] font-bold cursor-pointer whitespace-nowrap"
                  >
                    Level Eaves ({focusedLevelEaveIds.length})
                  </button>
                )}
                {onChangeSelectedEdgeIds && allEaveEdgeIds.length >= 2 && (
                  <button
                    type="button"
                    onClick={() => onChangeSelectedEdgeIds(allEaveEdgeIds)}
                    className="px-2 py-1 rounded-lg bg-paper hover:bg-raised border border-line text-ink-2 text-[11px] font-bold cursor-pointer whitespace-nowrap"
                  >
                    All Eaves ({allEaveEdgeIds.length})
                  </button>
                )}
                {onChangeSelectedEdgeIds && allUnclassifiedEdgeIds.length >= 1 && (
                  <button
                    type="button"
                    onClick={() => onChangeSelectedEdgeIds(allUnclassifiedEdgeIds)}
                    className="px-2 py-1 rounded-lg bg-paper hover:bg-raised border border-warning/30 text-warning text-[11px] font-bold cursor-pointer whitespace-nowrap"
                  >
                    Unclassified ({allUnclassifiedEdgeIds.length})
                  </button>
                )}
                {onChangeSelectedWallFacetIds && allUndetailedWallIds.length >= 1 && (
                  <button
                    type="button"
                    onClick={() => onChangeSelectedWallFacetIds(allUndetailedWallIds)}
                    className="px-2 py-1 rounded-lg bg-paper hover:bg-raised border border-warning/30 text-warning text-[11px] font-bold cursor-pointer whitespace-nowrap"
                  >
                    Undetailed Walls ({allUndetailedWallIds.length})
                  </button>
                )}
              </div>
            </div>

            {/* Batch Roof Faces Card */}
            {selectedPlanesList.length >= 2 && (
              <div className="bg-surface border border-line p-3.5 rounded-xl space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-ink text-[11px] uppercase tracking-wider">
                    Batch Apply · {selectedPlanesList.length} Roof Faces
                  </span>
                  <span className="text-[11px] font-mono text-cobalt tabular-nums">
                    {commonPitch !== null ? `${commonPitch} °` : 'Multiple'}
                  </span>
                </div>

                {!isLockedView && onBatchPlanePitch && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-muted">Draft Pitch</span>
                      <span className="font-mono font-bold text-xs text-cobalt tabular-nums">
                        {batchPitchDraft} °
                      </span>
                    </div>
                    <input
                      type="range"
                      min={3}
                      max={50}
                      step={0.5}
                      value={batchPitchDraft}
                      onChange={(e) => setBatchPitchDraft(parseFloat(e.target.value))}
                      className="w-full accent-cobalt cursor-pointer h-2"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        onBatchPlanePitch(
                          selectedPlanesList.map((p) => p.id),
                          batchPitchDraft
                        )
                      }
                      className="w-full py-1.5 px-3 rounded-xl bg-cobalt hover:bg-cobalt-hover text-white text-[11px] font-bold cursor-pointer whitespace-nowrap"
                    >
                      Apply {batchPitchDraft} ° to {selectedPlanesList.length} faces
                    </button>
                    <div className="grid grid-cols-5 gap-1.5">
                      {[5, 12, 15, 22.5, 30].map((deg) => (
                        <button
                          key={deg}
                          type="button"
                          onClick={() => {
                            setBatchPitchDraft(deg);
                            onBatchPlanePitch(
                              selectedPlanesList.map((p) => p.id),
                              deg
                            );
                          }}
                          className={`py-1.5 rounded-lg text-[11px] font-mono font-bold border cursor-pointer ${
                            commonPitch !== null && Math.abs(commonPitch - deg) < 0.2
                              ? 'bg-cobalt text-white border-cobalt'
                              : 'bg-paper hover:bg-raised text-ink-2 border-line'
                          }`}
                        >
                          {deg} °
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {!isLockedView && onBatchPlaneDirection && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-bold text-muted">
                      <span>Lay Direction (Underlap)</span>
                      <span className="text-ink-2 font-mono">
                        {commonDir ? (commonDir === 'left' ? 'Left → Right' : 'Right → Left') : 'Multiple'}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 p-1 bg-paper rounded-xl border border-line">
                      <button
                        type="button"
                        onClick={() =>
                          onBatchPlaneDirection(
                            selectedPlanesList.map((p) => p.id),
                            'left'
                          )
                        }
                        className={`py-1.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                          commonDir === 'left'
                            ? 'bg-cobalt text-white'
                            : 'text-muted hover:text-ink'
                        }`}
                      >
                        Left → Right
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onBatchPlaneDirection(
                            selectedPlanesList.map((p) => p.id),
                            'right'
                          )
                        }
                        className={`py-1.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                          commonDir === 'right'
                            ? 'bg-cobalt text-white'
                            : 'text-muted hover:text-ink'
                        }`}
                      >
                        Right → Left
                      </button>
                    </div>
                  </div>
                )}

                {!isLockedView && onBatchPlaneEaveHeight && (
                  <div className="flex items-center justify-between gap-2 bg-paper border border-line rounded-xl px-2.5 py-1.5">
                    <span className="text-[11px] font-bold text-warning">Pin Eave Z (m)</span>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        step="0.1"
                        min="0.5"
                        max="15"
                        value={batchPlaneZ}
                        onChange={(e) => setBatchPlaneZ(e.target.value)}
                        className="w-16 bg-surface border border-warning/30 rounded px-2 py-1 text-right font-mono font-bold text-ink text-[11px] tabular-nums"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const val = parseFloat(batchPlaneZ);
                          if (Number.isFinite(val) && val >= 0.5) {
                            onBatchPlaneEaveHeight(
                              selectedPlanesList.map((p) => p.id),
                              val
                            );
                          }
                        }}
                        className="px-2 py-1 rounded-lg bg-cobalt hover:bg-cobalt-hover text-white text-[11px] font-bold cursor-pointer"
                      >
                        Pin Z
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onBatchPlaneEaveHeight(
                            selectedPlanesList.map((p) => p.id),
                            null
                          )
                        }
                        className="px-2 py-1 rounded-lg bg-raised hover:bg-sunken text-ink text-[11px] font-bold cursor-pointer"
                      >
                        Clear
                      </button>
                    </div>
                  </div>
                )}

                {!isLockedView && onBatchPlaneOrderedSheetLength && (
                  <div className="flex items-center justify-between gap-2 bg-paper border border-line rounded-xl px-2.5 py-1.5">
                    <span className="text-[11px] font-bold text-cobalt">BOM Sheet (mm)</span>
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        step="10"
                        min="300"
                        max="30000"
                        placeholder="e.g. 5450"
                        value={batchSheetMm}
                        onChange={(e) => setBatchSheetMm(e.target.value)}
                        className="w-20 bg-surface border border-line-strong rounded px-2 py-1 text-right font-mono font-bold text-ink text-[11px]"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const parsed = parseFloat(batchSheetMm);
                          if (Number.isFinite(parsed) && parsed >= 300) {
                            onBatchPlaneOrderedSheetLength(
                              selectedPlanesList.map((p) => p.id),
                              +(Math.round(parsed) / 1000).toFixed(3)
                            );
                          }
                        }}
                        className="px-2 py-1 rounded-lg bg-cobalt hover:bg-cobalt-hover text-white text-[11px] font-bold cursor-pointer"
                      >
                        Set
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onBatchPlaneOrderedSheetLength(
                            selectedPlanesList.map((p) => p.id),
                            undefined
                          )
                        }
                        className="px-1.5 py-1 rounded-lg bg-raised hover:bg-sunken text-ink-2 text-[11px] font-bold cursor-pointer"
                      >
                        Auto
                      </button>
                    </div>
                  </div>
                )}
                {!isLockedView && (onDeletePlanes || onDeletePlane) && (
                  <button
                    type="button"
                    onClick={() => {
                      const ids = selectedPlanesList.map((p) => p.id);
                      if (onDeletePlanes) onDeletePlanes(ids);
                      else ids.forEach((pid) => onDeletePlane?.(pid));
                      onChangeSelectedPlaneIds?.([]);
                    }}
                    className="w-full py-2 rounded-xl bg-danger-tint hover:bg-danger-tint border border-danger/30 text-danger text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete {selectedPlanesList.length} Selected Faces</span>
                  </button>
                )}
              </div>
            )}

            {/* Batch Perimeter Edges Card */}
            {selectedEdgesList.length >= 2 && (
              <div className="bg-surface border border-line p-3.5 rounded-xl space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-ink text-[11px] uppercase tracking-wider">
                    Batch Apply · {selectedEdgesList.length} Perimeter Edges
                  </span>
                  <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-paper border border-line text-cobalt">
                    {commonEdgeType ? getRoofEdgeTypeMeta(commonEdgeType).shortLabel : 'Multiple'}
                  </span>
                </div>

                {!isLockedView && onBatchEdgeType && (
                  <div className="grid grid-cols-2 gap-1.5">
                    {ROOF_LINE_TYPE_CATALOG.map((item) => {
                      const active = commonEdgeType === item.edgeType;
                      return (
                        <button
                          key={item.edgeType}
                          type="button"
                          onClick={() =>
                            onBatchEdgeType(
                              selectedEdgesList.map((e) => e.id),
                              item.edgeType
                            )
                          }
                          className={`px-2 py-1.5 rounded-xl border text-left text-[11px] font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                            active
                              ? 'bg-cobalt-tint border-cobalt text-ink'
                              : 'bg-paper border-line text-ink-2 hover:border-line'
                          }`}
                        >
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: item.colorHex }}
                          />
                          <span className="truncate">{item.shortLabel}</span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {!isLockedView && onBatchEdgeHeight && (
                  <div className="flex items-center justify-between gap-2 bg-paper border border-line rounded-xl px-2.5 py-1.5">
                    <span className="text-[11px] font-bold text-warning">Pin Edge Z (m)</span>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        step="0.1"
                        min="0.5"
                        max="15"
                        value={batchEdgeZ}
                        onChange={(e) => setBatchEdgeZ(e.target.value)}
                        className="w-16 bg-surface border border-warning/30 rounded px-2 py-1 text-right font-mono font-bold text-ink text-[11px] tabular-nums"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const val = parseFloat(batchEdgeZ);
                          if (Number.isFinite(val) && val >= 0.5) {
                            onBatchEdgeHeight(
                              selectedEdgesList.map((e) => e.id),
                              val
                            );
                          }
                        }}
                        className="px-2 py-1 rounded-lg bg-cobalt hover:bg-cobalt-hover text-white text-[11px] font-bold cursor-pointer"
                      >
                        Pin Z
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onBatchEdgeHeight(
                            selectedEdgesList.map((e) => e.id),
                            null
                          )
                        }
                        className="px-2 py-1 rounded-lg bg-raised hover:bg-sunken text-ink text-[11px] font-bold cursor-pointer"
                      >
                        Clear
                      </button>
                    </div>
                  </div>
                )}

                {!isLockedView && onBatchEdgeWall && (
                  <div className="bg-paper border border-line rounded-xl p-2.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-ink-2">
                        Wall Below Roof ({commonEdgeWall === null ? 'Multiple' : commonEdgeWall ? 'ON' : 'OFF'})
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            onBatchEdgeWall(
                              selectedEdgesList.map((e) => e.id),
                              { hasWall: true }
                            )
                          }
                          className={`px-2 py-0.5 rounded text-[11px] font-bold cursor-pointer ${
                            commonEdgeWall === true
                              ? 'bg-cobalt text-white'
                              : 'bg-raised text-ink-2 hover:text-ink'
                          }`}
                        >
                          Wall ON
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onBatchEdgeWall(
                              selectedEdgesList.map((e) => e.id),
                              { hasWall: false }
                            )
                          }
                          className={`px-2 py-0.5 rounded text-[11px] font-bold cursor-pointer ${
                            commonEdgeWall === false
                              ? 'bg-sunken text-ink'
                              : 'bg-raised text-muted hover:text-ink'
                          }`}
                        >
                          OFF
                        </button>
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-[11px] text-muted font-bold">Eave Setback</span>
                      <div className="flex items-center gap-1">
                        {[0, 0.45, 0.6].map((sb) => (
                          <button
                            key={sb}
                            type="button"
                            onClick={() =>
                              onBatchEdgeWall(
                                selectedEdgesList.map((e) => e.id),
                                { hasWall: true, eaveSetbackM: sb }
                              )
                            }
                            className="px-1.5 py-0.5 rounded bg-raised hover:bg-cobalt-hover text-ink text-[11px] font-mono font-bold cursor-pointer"
                          >
                            {sb === 0 ? '0 m' : `${sb} m`}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Batch Roof Skeleton Lines Card */}
            {selectedSkeletonList.length >= 2 && (
              <div className="bg-surface border border-line p-3.5 rounded-xl space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-ink text-[11px] uppercase tracking-wider">
                    Batch Apply · {selectedSkeletonList.length} Roof Lines
                  </span>
                  <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-paper border border-line text-cobalt">
                    {commonSkelType ? getSkeletonLineTypeMeta(commonSkelType).shortLabel : 'Multiple'}
                  </span>
                </div>

                {!isLockedView && onBatchSkeletonLineType && (
                  <div className="grid grid-cols-2 gap-1.5">
                    {ROOF_LINE_TYPE_CATALOG.map((item) => {
                      const active = commonSkelType === item.lineType;
                      return (
                        <button
                          key={item.lineType}
                          type="button"
                          onClick={() =>
                            onBatchSkeletonLineType(
                              selectedSkeletonList.map((s) => s.id),
                              item.lineType
                            )
                          }
                          className={`px-2 py-1.5 rounded-xl border text-left text-[11px] font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                            active
                              ? 'bg-cobalt-tint border-cobalt text-ink'
                              : 'bg-paper border-line text-ink-2 hover:border-line'
                          }`}
                        >
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: item.colorHex }}
                          />
                          <span className="truncate">{item.shortLabel}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Batch Wall Facets Card */}
            {selectedWallFacetsList.length >= 2 && (
              <div className="bg-surface border border-line p-3.5 rounded-xl space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-ink text-[11px] uppercase tracking-wider">
                    Batch Apply · {selectedWallFacetsList.length} Wall Faces
                  </span>
                  <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-paper border border-line text-warning">
                    {commonWallClad ? getWallCladdingMeta(commonWallClad).shortLabel : 'Multiple'}
                  </span>
                </div>

                {!isLockedView && onBatchWallUpdate && (
                  <>
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-bold text-muted uppercase">
                        Cladding Material
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        {WALL_CLADDING_OPTIONS.map((opt) => (
                          <button
                            key={opt.type}
                            type="button"
                            onClick={() =>
                              onBatchWallUpdate(
                                selectedWallFacetsList.map((f) => f.id),
                                { claddingType: opt.type as WallCladdingType }
                              )
                            }
                            className={`px-2 py-1.5 rounded-xl border text-left text-[11px] font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                              commonWallClad === opt.type
                                ? 'bg-cobalt-tint border-cobalt text-ink'
                                : 'bg-paper border-line text-ink-2 hover:border-line'
                            }`}
                          >
                            <span
                              className="w-2.5 h-2.5 rounded-xs shrink-0 border border-line"
                              style={{ backgroundColor: opt.hex }}
                            />
                            <span className="truncate">{opt.shortLabel}</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] font-bold text-muted uppercase">
                        <span>Wall Role / Kind</span>
                        <span className="font-mono text-ink-2">
                          {commonWallKind ? getWallFacetKindMeta(commonWallKind).shortLabel : 'Multiple'}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        {WALL_FACET_KIND_OPTIONS.map((opt) => (
                          <button
                            key={opt.kind}
                            type="button"
                            onClick={() =>
                              onBatchWallUpdate(
                                selectedWallFacetsList.map((f) => f.id),
                                { kind: opt.kind }
                              )
                            }
                            className={`px-2 py-1.5 rounded-xl border text-left text-[11px] font-bold truncate cursor-pointer transition-colors ${
                              commonWallKind === opt.kind
                                ? 'bg-warning-tint border-warning text-ink'
                                : 'bg-paper border-line text-ink-2 hover:border-line'
                            }`}
                          >
                            {opt.shortLabel}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-2 bg-paper border border-line rounded-xl p-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-ink-2">Height Source</span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              onBatchWallUpdate(
                                selectedWallFacetsList.map((f) => f.id),
                                { heightSource: 'roof' }
                              )
                            }
                            className={`px-2 py-0.5 rounded text-[11px] font-bold cursor-pointer ${
                              commonWallHeightSrc === 'roof'
                                ? 'bg-cobalt text-white'
                                : 'bg-raised text-ink-2 hover:text-ink'
                            }`}
                          >
                            From Roof
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onBatchWallUpdate(
                                selectedWallFacetsList.map((f) => f.id),
                                { heightSource: 'manual' }
                              )
                            }
                            className={`px-2 py-0.5 rounded text-[11px] font-bold cursor-pointer ${
                              commonWallHeightSrc === 'manual'
                                ? 'bg-cobalt text-white'
                                : 'bg-raised text-ink-2 hover:text-ink'
                            }`}
                          >
                            Manual
                          </button>
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-warning">Height (m)</span>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            step="0.05"
                            min="0.4"
                            max="12"
                            value={batchWallH}
                            onChange={(e) => setBatchWallH(e.target.value)}
                            className="w-16 bg-surface border border-warning/30 rounded px-2 py-1 text-right font-mono font-bold text-ink text-[11px]"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const val = parseFloat(batchWallH);
                              if (Number.isFinite(val) && val >= 0.4) {
                                onBatchWallUpdate(
                                  selectedWallFacetsList.map((f) => f.id),
                                  { heightM: val }
                                );
                              }
                            }}
                            className="px-2 py-1 rounded-lg bg-cobalt hover:bg-cobalt-hover text-white text-[11px] font-bold cursor-pointer"
                          >
                            Apply H
                          </button>
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        );
      })() : selectedAsset ? (() => {
        const hostPlane = planes.find((p) => p.id === selectedAsset.planeId) || null;
        const metrics = hostPlane
          ? computeAssetPlacementMetrics(hostPlane, selectedAsset)
          : null;
        const isDormer =
          selectedAsset.type === 'mono_dormer' || selectedAsset.type === 'gable_dormer';
        return (
        <>
          <div className="bg-surface border border-line p-3.5 rounded-xl space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-bold text-sm text-cobalt">
                {selectedAsset.label || selectedAsset.type.replace('_', ' ')}
              </span>
              <button
                onClick={() => onSelectAsset?.(null)}
                className="text-[11px] font-bold text-cobalt hover:text-cobalt cursor-pointer"
              >
                All Areas
              </button>
            </div>
            <p className="text-[11px] text-muted">
              Edit exact distances from the host eave or apex/ridge, or drag on Plan View.
            </p>
            {planes.length > 0 && (
              <div className="pt-1">
                <label className="text-[11px] font-bold uppercase text-muted block mb-1">
                  Host Roof Face
                </label>
                <select
                  disabled={isLockedView}
                  value={hostPlane?.id || ''}
                  onChange={(e) => {
                    const nextPlane = planes.find((p) => p.id === e.target.value);
                    if (nextPlane && onUpdateAsset) {
                      onUpdateAsset(repositionAssetToPlane(nextPlane, selectedAsset));
                    }
                  }}
                  className="w-full bg-paper border border-line rounded-xl px-2.5 py-1.5 text-xs font-bold text-ink focus:outline-hidden focus:border-cobalt disabled:opacity-60"
                >
                  {!hostPlane && <option value="">Unassigned — pick host face</option>}
                  {planes.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code}: {p.name} ({p.pitchDeg} °)
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {hostPlane && metrics && (
            <div className="bg-surface border border-line-strong p-3.5 rounded-xl space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-cobalt text-[11px] uppercase tracking-wider">
                  Slope Placement (Plan &amp; 3D Synced)
                </span>
                <span className="font-mono text-[11px] text-muted tabular-nums">
                  Run {metrics.runSlopeM.toFixed(2)} m
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="bg-paper p-2 rounded-xl border border-line space-y-1">
                  <label className="text-[11px] text-cobalt font-bold block">
                    {isDormer ? 'Front from Eave (m)' : 'From Eave (slope m)'}
                  </label>
                  <input
                    type="number"
                    step="0.05"
                    min="0.05"
                    max={Math.max(0.5, +(metrics.runSlopeM - metrics.depthSlopeM).toFixed(2))}
                    disabled={isLockedView}
                    value={metrics.distFromEaveM}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      if (Number.isFinite(val) && val >= 0 && onUpdateAsset) {
                        onUpdateAsset(
                          updateAssetFromPlacement(hostPlane, selectedAsset, {
                            distFromEaveM: val
                          })
                        );
                      }
                    }}
                    className="w-full bg-surface border border-line-strong rounded-lg px-2 py-1 text-ink font-mono font-bold text-xs tabular-nums focus:outline-hidden focus:border-cobalt disabled:opacity-60"
                  />
                </div>

                <div className="bg-paper p-2 rounded-xl border border-line space-y-1">
                  <label className="text-[11px] text-ink-2 font-bold block">
                    {isDormer ? 'Tie Clear to Apex (m)' : 'From Apex / Ridge (m)'}
                  </label>
                  <input
                    type="number"
                    step="0.05"
                    min="0"
                    max={Math.max(0.5, +(metrics.runSlopeM - metrics.depthSlopeM).toFixed(2))}
                    disabled={isLockedView}
                    value={metrics.distFromApexM}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      if (Number.isFinite(val) && val >= 0 && onUpdateAsset) {
                        onUpdateAsset(
                          updateAssetFromPlacement(hostPlane, selectedAsset, {
                            distFromApexM: val
                          })
                        );
                      }
                    }}
                    className="w-full bg-surface border border-line rounded-lg px-2 py-1 text-ink font-mono font-bold text-xs tabular-nums focus:outline-hidden focus:border-line disabled:opacity-60"
                  />
                </div>
              </div>

              <div className="bg-paper p-2 rounded-xl border border-line flex items-center justify-between gap-2">
                <label className="text-[11px] text-ink-2 font-bold">
                  Offset from Left Edge (m)
                </label>
                <input
                  type="number"
                  step="0.1"
                  min="0.2"
                  max={Math.max(1, +(metrics.eaveWidthM - 0.2).toFixed(2))}
                  disabled={isLockedView}
                  value={metrics.offsetFromLeftM}
                  onChange={(e) => {
                    const val = parseFloat(e.target.value);
                    if (Number.isFinite(val) && val >= 0 && onUpdateAsset) {
                      onUpdateAsset(
                        updateAssetFromPlacement(hostPlane, selectedAsset, {
                          offsetFromLeftM: val
                        })
                      );
                    }
                  }}
                  className="w-24 bg-surface border border-line rounded-lg px-2 py-1 text-ink font-mono font-bold text-xs tabular-nums text-right focus:outline-hidden focus:border-cobalt disabled:opacity-60"
                />
              </div>
            </div>
          )}

          <div className="bg-surface border border-line p-3.5 rounded-xl space-y-3">
            <div className="flex items-center justify-between">
              <label className="font-bold text-ink-2 text-[11px]">Width (across slope)</label>
              <span className="font-mono font-bold text-sm text-ink tabular-nums">
                {selectedAsset.widthM.toFixed(2)} m
              </span>
            </div>
            {!isLockedView && (
              <input
                type="range"
                min={0.5}
                max={6.0}
                step={0.1}
                value={selectedAsset.widthM}
                onChange={(e) => {
                  const val = parseFloat(e.target.value);
                  if (!onUpdateAsset) return;
                  if (hostPlane) {
                    onUpdateAsset(
                      updateAssetFromPlacement(hostPlane, selectedAsset, { widthM: val })
                    );
                  } else {
                    onUpdateAsset({ ...selectedAsset, widthM: val });
                  }
                }}
                className="w-full accent-cobalt cursor-pointer h-2"
              />
            )}

            <div className="flex items-center justify-between pt-1">
              <label className="font-bold text-ink-2 text-[11px]">Depth (plan run)</label>
              <span className="font-mono font-bold text-sm text-ink tabular-nums">
                {selectedAsset.depthM.toFixed(2)} m
              </span>
            </div>
            {!isLockedView && (
              <input
                type="range"
                min={0.5}
                max={5.0}
                step={0.1}
                value={selectedAsset.depthM}
                onChange={(e) => {
                  const val = parseFloat(e.target.value);
                  if (!onUpdateAsset) return;
                  if (hostPlane) {
                    onUpdateAsset(
                      updateAssetFromPlacement(hostPlane, selectedAsset, { depthM: val })
                    );
                  } else {
                    onUpdateAsset({ ...selectedAsset, depthM: val });
                  }
                }}
                className="w-full accent-cobalt cursor-pointer h-2"
              />
            )}

            {(selectedAsset.type === 'mono_dormer' || selectedAsset.type === 'gable_dormer') && (
              <>
                <div className="flex items-center justify-between pt-1">
                  <label className="font-bold text-ink-2 text-[11px]">Dormer Roof Pitch</label>
                  <span className="font-mono font-bold text-sm text-cobalt tabular-nums">
                    {selectedAsset.dormerPitchDeg ?? (selectedAsset.type === 'mono_dormer' ? 12 : 25)} °
                  </span>
                </div>
                {!isLockedView && (
                  <input
                    type="range"
                    min={4}
                    max={45}
                    step={0.5}
                    value={selectedAsset.dormerPitchDeg ?? (selectedAsset.type === 'mono_dormer' ? 12 : 25)}
                    onChange={(e) =>
                      onUpdateAsset?.({
                        ...selectedAsset,
                        dormerPitchDeg: parseFloat(e.target.value)
                      })
                    }
                    className="w-full accent-cobalt cursor-pointer h-2"
                  />
                )}

                {selectedAsset.type === 'gable_dormer' &&
                  (() => {
                    const hostPlane = planes.find((p) => p.id === selectedAsset.planeId);
                    const geom = hostPlane ? computeGableDormerGeometry(hostPlane, selectedAsset) : null;
                    if (!geom) return null;
                    return (
                      <div className="mt-2 pt-2.5 border-t border-line grid grid-cols-2 gap-2 text-[11px]">
                        <div className="bg-paper p-2 rounded-xl border border-line">
                          <div className="text-[11px] text-muted">Valley Angle</div>
                          <div className="font-mono font-bold text-warning text-xs tabular-nums">
                            {geom.valleyAngleDeg} ° ({geom.hostPitchDeg} ° host)
                          </div>
                        </div>
                        <div className="bg-paper p-2 rounded-xl border border-line">
                          <div className="text-[11px] text-muted">Valley Tie Run</div>
                          <div className="font-mono font-bold text-ink text-xs tabular-nums">
                            {geom.deltaVValley.toFixed(2)} m
                          </div>
                        </div>
                      </div>
                    );
                  })()}
              </>
            )}
          </div>

          {!isLockedView && (
            <button
              onClick={() => onDeleteAsset?.(selectedAsset.id)}
              className="w-full py-2.5 px-3.5 rounded-xl bg-danger-tint hover:bg-danger-tint text-danger border border-danger/30 text-xs font-bold transition-colors cursor-pointer flex items-center justify-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Remove Feature</span>
            </button>
          )}
        </>
        );
      })() : selectedPitchBreak ? (
        <>
          <div className="bg-surface border border-line p-3.5 rounded-xl space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-bold text-sm text-warning">Change of Pitch Line</span>
              <button
                onClick={() => onSelectPitchBreak?.(null)}
                className="text-[11px] font-bold text-cobalt hover:text-cobalt cursor-pointer"
              >
                All Areas
              </button>
            </div>
            <p className="text-[11px] text-muted">
              Splits slope into independent lower apron and upper main sheets.
            </p>
          </div>

          <div className="bg-surface border border-line p-3.5 rounded-xl space-y-3">
            <div className="flex items-center justify-between">
              <label className="font-bold text-ink-2 text-[11px]">Lower Apron Pitch</label>
              <span className="font-mono font-bold text-sm text-warning tabular-nums">
                {selectedPitchBreak.lowerPitchDeg} °
              </span>
            </div>
            {!isLockedView && (
              <input
                type="range"
                min={3}
                max={35}
                step={0.5}
                value={selectedPitchBreak.lowerPitchDeg}
                onChange={(e) =>
                  onUpdatePitchBreak?.({
                    ...selectedPitchBreak,
                    lowerPitchDeg: parseFloat(e.target.value)
                  })
                }
                className="w-full accent-warning cursor-pointer h-2"
              />
            )}

            <div className="flex items-center justify-between pt-1">
              <label className="font-bold text-ink-2 text-[11px]">Break Dist from Eave</label>
              <span className="font-mono font-bold text-sm text-ink tabular-nums">
                {selectedPitchBreak.splitPlanDistM.toFixed(2)} m
              </span>
            </div>
            {!isLockedView && (
              <input
                type="range"
                min={0.6}
                max={6.0}
                step={0.1}
                value={selectedPitchBreak.splitPlanDistM}
                onChange={(e) =>
                  onUpdatePitchBreak?.({
                    ...selectedPitchBreak,
                    splitPlanDistM: parseFloat(e.target.value)
                  })
                }
                className="w-full accent-warning cursor-pointer h-2"
              />
            )}
          </div>

          {!isLockedView && onSelectLineForFlashing && (
            <button
              onClick={() => onSelectLineForFlashing(selectedPitchBreak.id)}
              className="w-full py-2.5 px-3.5 rounded-xl bg-success-tint hover:bg-success-tint text-success border border-success/30 text-xs font-bold transition-colors cursor-pointer flex items-center justify-center gap-1.5"
            >
              <PenTool className="w-3.5 h-3.5" />
              <span>Draw / Assign Apron Flashing</span>
            </button>
          )}

          {!isLockedView && (
            <button
              onClick={() => onDeletePitchBreak?.(selectedPitchBreak.id)}
              className="w-full py-2.5 px-3.5 rounded-xl bg-danger-tint hover:bg-danger-tint text-danger border border-danger/30 text-xs font-bold transition-colors cursor-pointer flex items-center justify-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Remove Pitch Break</span>
            </button>
          )}
        </>
      ) : selectedPlane ? (
        <>
          {/* 1. Selected Plane Identification */}
          <div className="bg-surface border border-line p-3.5 rounded-xl space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span
                  className="w-3.5 h-3.5 rounded-full shrink-0 shadow-none"
                  style={{ backgroundColor: faceHexFor(selectedPlane.color) }}
                />
                <span className="font-bold text-sm text-ink">
                  {selectedPlane.label || `Area ${selectedPlane.code}`}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-muted font-mono">
                  Seq #{selectedPlane.sequenceIndex || 1}
                </span>
                <button
                  onClick={() => onSelectPlane(null)}
                  className="text-[11px] font-bold text-cobalt hover:text-cobalt cursor-pointer"
                >
                  All Areas
                </button>
              </div>
            </div>
            <p className="text-[11px] text-muted font-medium">
              {selectedPlane.name || 'Roof Slope Section'}
            </p>

            {/* Start Edge Tag & Quick Convert to Gable (Editable stages only) */}
            <div className="pt-1 flex flex-wrap items-center gap-2">
              {isStart ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-success-tint text-success font-bold text-[11px] border border-success/30">
                  ★ Start Face (#1)
                </span>
              ) : (
                !isLockedView && (
                  <button
                    onClick={() => onSetStartPlane(selectedPlane.id)}
                    className="px-3 py-1.5 rounded-xl bg-raised hover:bg-success-tint hover:text-success hover:border-success/30 text-ink-2 border border-line text-[11px] font-bold transition-all cursor-pointer flex items-center gap-1"
                  >
                    <span>★ Make Start Edge</span>
                  </button>
                )
              )}

              {!isLockedView && onToggleEdgeGable && selectedPlane.eaveEdgeId && (
                <button
                  onClick={() => onToggleEdgeGable(selectedPlane.eaveEdgeId, 'gable')}
                  className="px-3 py-1.5 rounded-xl bg-cobalt-tint hover:bg-cobalt-tint text-cobalt hover:text-ink border border-line-strong text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap"
                >
                  Convert to Gable End
                </button>
              )}

              {!isLockedView && onChangeSelectedPlaneIds && focusedLevelPlanes.length >= 2 && (
                <button
                  type="button"
                  onClick={() => onChangeSelectedPlaneIds(focusedLevelPlanes.map((p) => p.id))}
                  className="px-3 py-1.5 rounded-xl bg-cobalt-tint hover:bg-cobalt-tint text-cobalt border border-line-strong text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap"
                >
                  Batch ({focusedLevelPlanes.length} level faces)
                </button>
              )}

              {!isLockedView && (onDeletePlanes || onDeletePlane) && (
                <button
                  type="button"
                  onClick={() => {
                    if (onDeletePlanes) onDeletePlanes([selectedPlane.id]);
                    else onDeletePlane?.(selectedPlane.id);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-danger-tint hover:bg-danger-tint text-danger border border-danger/30 text-[11px] font-bold transition-all cursor-pointer flex items-center gap-1 whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete Face</span>
                </button>
              )}
            </div>
          </div>

          {/* 1B. Ordered Sheet Length (Site Measure Override — Does Not Change Plan Geometry) */}
          {(() => {
            const modeledMm = Math.round((selectedPlane.slopeLength || 0) * 1000);
            const orderedMm = selectedPlane.orderedSheetLengthM
              ? Math.round(selectedPlane.orderedSheetLengthM * 1000)
              : null;
            const isOverridden = orderedMm !== null && orderedMm !== modeledMm;
            return (
              <div className="bg-surface border border-line-strong p-3.5 rounded-xl space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-cobalt text-[11px] uppercase tracking-wider">
                    Ordered Sheet Length (mm)
                  </span>
                  <span className="text-[11px] font-mono text-muted tabular-nums">
                    Plan: {modeledMm} mm
                  </span>
                </div>

                {isLockedView || !onUpdatePlaneOrderedSheetLength ? (
                  <div className="bg-paper p-2.5 rounded-xl border border-line flex items-center justify-between">
                    <span className="text-[11px] text-muted">Sheet Cut to Order</span>
                    <span className="font-mono font-bold text-cobalt text-sm tabular-nums">
                      {orderedMm ?? modeledMm} mm
                      {isOverridden ? ' (Site Measured)' : ''}
                    </span>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center gap-1.5">
                      <div className="relative flex-1">
                        <input
                          type="number"
                          inputMode="numeric"
                          step="5"
                          min="300"
                          max="30000"
                          value={sheetLenDraftMm}
                          onFocus={(e) => e.currentTarget.select()}
                          onChange={(e) => setSheetLenDraftMm(e.target.value)}
                          onBlur={commitSheetLenDraft}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              commitSheetLenDraft();
                              (e.currentTarget as HTMLInputElement).blur();
                            }
                          }}
                          placeholder={String(modeledMm || 5450)}
                          className="w-full bg-paper border border-line rounded-xl pl-3 pr-9 py-2 text-ink font-mono font-bold text-sm tabular-nums focus:outline-hidden focus:border-cobalt"
                        />
                        <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] font-mono font-bold text-muted pointer-events-none">
                          mm
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={commitSheetLenDraft}
                        className="px-3 py-2 rounded-xl bg-cobalt hover:bg-cobalt-hover text-white text-xs font-bold cursor-pointer shrink-0 flex items-center gap-1"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Set</span>
                      </button>
                      {isOverridden && (
                        <button
                          type="button"
                          onClick={() => onUpdatePlaneOrderedSheetLength(selectedPlane.id, undefined)}
                          className="px-2.5 py-2 rounded-xl bg-raised hover:bg-sunken text-ink-2 hover:text-ink text-[11px] font-bold cursor-pointer shrink-0"
                        >
                          Reset
                        </button>
                      )}
                    </div>
                    <p className="text-[11px] text-muted">
                      {isOverridden
                        ? `Using ${orderedMm} mm in BOM & cut list (plan geometry remains ${modeledMm} mm).`
                        : 'Type actual field sheet length (e.g. 5435). Leaves plan geometry unchanged.'}
                    </p>
                  </>
                )}
              </div>
            );
          })()}

          {/* 2. Pitch & Lay Direction (Interactive when editable, clear spec summary when locked/installing) */}
          {isLockedView ? (
            <div className="bg-surface border border-line p-3.5 rounded-xl grid grid-cols-2 gap-2 text-xs">
              <div className="bg-paper p-2.5 rounded-xl border border-line">
                <div className="text-[11px] text-muted">Roof Pitch</div>
                <div className="font-mono font-bold text-cobalt text-sm mt-0.5">
                  {selectedPlane.pitchDeg} °
                </div>
              </div>
              <div className="bg-paper p-2.5 rounded-xl border border-line">
                <div className="text-[11px] text-muted">Lay Direction</div>
                <div className="font-bold text-ink text-xs mt-0.5">
                  {selectedPlane.underlapSide === 'left' ? 'Left to Right' : 'Right to Left'}
                </div>
              </div>
              <div className="bg-paper p-2.5 rounded-xl border border-line">
                <div className="text-[11px] text-muted">Eave Width</div>
                <div className="font-mono font-bold text-ink text-xs mt-0.5 tabular-nums">
                  {(selectedPlane.eaveWidthM ?? (selectedPlane.planPolygon[1] ? dist(selectedPlane.planPolygon[0], selectedPlane.planPolygon[1]) : 10)).toFixed(2)} m
                </div>
              </div>
              <div className="bg-paper p-2.5 rounded-xl border border-line">
                <div className="text-[11px] text-muted">Eave Height Z</div>
                <div className="font-mono font-bold text-warning text-xs mt-0.5 tabular-nums">
                  {(selectedPlane.eaveHeightM ?? 2.7).toFixed(2)} m
                </div>
              </div>
            </div>
          ) : (
            <>
              <div className="bg-surface border border-line p-3.5 rounded-xl space-y-3">
                <div className="flex items-center justify-between">
                  <label className="font-bold text-ink-2 text-[11px] uppercase tracking-wider">
                    Roof Pitch (Slope)
                  </label>
                  <span className="font-mono font-bold text-base text-cobalt">
                    {selectedPlane.pitchDeg} °
                  </span>
                </div>

                <input
                  type="range"
                  min={3}
                  max={50}
                  step={0.5}
                  value={selectedPlane.pitchDeg}
                  onChange={(e) => onUpdatePlanePitch(selectedPlane.id, parseFloat(e.target.value))}
                  className="w-full accent-cobalt cursor-pointer h-2"
                />

                <div className="grid grid-cols-5 gap-1.5 pt-0.5">
                  {[5, 12, 15, 22.5, 30].map((deg) => (
                    <button
                      key={deg}
                      onClick={() => onUpdatePlanePitch(selectedPlane.id, deg)}
                      className={`py-2 sm:py-1 rounded-xl sm:rounded-md text-[11px] sm:text-[11px] font-mono font-bold transition-colors cursor-pointer border ${
                        Math.abs(selectedPlane.pitchDeg - deg) < 0.2
                          ? 'bg-cobalt text-white border-cobalt'
                          : 'bg-raised hover:bg-raised text-muted border-line hover:text-ink'
                      }`}
                    >
                      {deg} °
                    </button>
                  ))}
                </div>
              </div>

              <div className="bg-surface border border-line p-3.5 rounded-xl space-y-2">
                <label className="font-bold text-ink-2 text-[11px] uppercase tracking-wider block">
                  Lay Direction (Underlap)
                </label>
                <div className="grid grid-cols-2 gap-1.5 p-1 bg-paper rounded-xl border border-line">
                  <button
                    onClick={() => onUpdatePlaneDirection(selectedPlane.id, 'left')}
                    className={`py-2 sm:py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      selectedPlane.underlapSide === 'left'
                        ? 'bg-cobalt text-white shadow-none'
                        : 'text-muted hover:text-ink'
                    }`}
                  >
                    Left to Right
                  </button>
                  <button
                    onClick={() => onUpdatePlaneDirection(selectedPlane.id, 'right')}
                    className={`py-2 sm:py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      selectedPlane.underlapSide === 'right'
                        ? 'bg-cobalt text-white shadow-none'
                        : 'text-muted hover:text-ink'
                    }`}
                  >
                    Right to Left
                  </button>
                </div>
                <p className="text-[11px] text-muted">
                  Laps face away from prevailing wind to prevent capillary siphoning.
                </p>
              </div>

              {(() => {
                const owningOutline =
                  levels.find((l) => l.id === (selectedPlane.levelId || activeLevelId))?.outline || outline;
                const eaveEdgeObj = selectedPlane.eaveEdgeId
                  ? owningOutline?.edges.find((e) => e.id === selectedPlane.eaveEdgeId) || null
                  : null;
                const isPinned = eaveEdgeObj ? isEdgeEaveHeightPinned(eaveEdgeObj) : false;
                const edgeConflict = eaveEdgeObj
                  ? eaveHeightConflicts.find((c) => c.edgeIds.includes(eaveEdgeObj.id))
                  : undefined;

                return (
                  <div className="bg-surface border border-line p-3.5 rounded-xl space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-ink-2 text-[11px] uppercase tracking-wider">
                        Wall Footprint &amp; Height (Z)
                      </span>
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`text-[11px] font-bold px-1.5 py-0.5 rounded border tabular-nums ${
                            edgeConflict
                              ? 'bg-danger-tint text-danger border-danger/30'
                              : isPinned
                              ? 'bg-warning-tint text-warning border-warning/30'
                              : 'bg-paper text-muted border-line'
                          }`}
                        >
                          {edgeConflict ? 'Conflict' : isPinned ? 'Pinned' : 'Pitch-ruled'}
                        </span>
                        {selectedPlane.levelCode && (
                          <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-warning-tint text-warning border border-warning/30">
                            {selectedPlane.levelCode}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div className="bg-paper p-2 rounded-xl border border-line space-y-1">
                        <label className="text-[11px] text-muted font-bold block">Eave Length (m)</label>
                        <input
                          type="number"
                          step="0.1"
                          min="0.5"
                          max="40"
                          value={planeEaveLenDraft}
                          onFocus={(e) => {
                            focusedFieldRef.current = 'planeEaveLen';
                            e.currentTarget.select();
                          }}
                          onChange={(e) => setPlaneEaveLenDraft(e.target.value)}
                          onBlur={() => {
                            focusedFieldRef.current = null;
                            const val = parseFloat(planeEaveLenDraft);
                            if (Number.isFinite(val) && val > 0.4 && onUpdateEdgeLength && selectedPlane.eaveEdgeId) {
                              onUpdateEdgeLength(selectedPlane.eaveEdgeId, val);
                              setPlaneEaveLenDraft(String(+val.toFixed(2)));
                            } else {
                              setPlaneEaveLenDraft(String(currentPlaneEaveLen));
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
                            if (e.key === 'Escape') {
                              focusedFieldRef.current = null;
                              setPlaneEaveLenDraft(String(currentPlaneEaveLen));
                              (e.currentTarget as HTMLInputElement).blur();
                            }
                          }}
                          className="w-full bg-surface border border-line rounded-lg px-2 py-1.5 text-ink font-mono font-bold text-xs tabular-nums focus:outline-hidden focus:border-cobalt"
                        />
                      </div>

                      <div className="bg-paper p-2 rounded-xl border border-warning/30 space-y-1">
                        <label className="text-[11px] text-warning font-bold block">
                          {isPinned ? 'Pinned Eave Z (m)' : 'Eave Height Z (m)'}
                        </label>
                        <input
                          type="number"
                          step="0.1"
                          min="0.5"
                          max="15"
                          value={planeEaveZDraft}
                          onFocus={(e) => {
                            focusedFieldRef.current = 'planeEaveZ';
                            e.currentTarget.select();
                          }}
                          onChange={(e) => setPlaneEaveZDraft(e.target.value)}
                          onBlur={() => {
                            focusedFieldRef.current = null;
                            const val = parseFloat(planeEaveZDraft);
                            if (Number.isFinite(val) && val >= 0.5 && onUpdatePlaneEaveHeight) {
                              onUpdatePlaneEaveHeight(selectedPlane.id, val);
                              setPlaneEaveZDraft(String(+val.toFixed(2)));
                            } else {
                              setPlaneEaveZDraft(String(currentPlaneEaveZ));
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
                            if (e.key === 'Escape') {
                              focusedFieldRef.current = null;
                              setPlaneEaveZDraft(String(currentPlaneEaveZ));
                              (e.currentTarget as HTMLInputElement).blur();
                            }
                          }}
                          className="w-full bg-surface border border-warning/30 rounded-lg px-2 py-1.5 text-ink font-mono font-bold text-xs tabular-nums focus:outline-hidden focus:border-warning"
                        />
                      </div>
                    </div>

                    {!isLockedView && (onUpdatePlaneEaveHeight || onUpdateEdgeEaveHeight) && (
                      <div className="space-y-1.5">
                        <div className="grid grid-cols-3 gap-1.5">
                          {[
                            { label: '2.7 m (1F)', z: 2.7 },
                            { label: '4.1 m (Split)', z: 4.1 },
                            { label: '5.4 m (2F)', z: 5.4 }
                          ].map((preset) => (
                            <button
                              key={preset.z}
                              type="button"
                              onClick={() => onUpdatePlaneEaveHeight?.(selectedPlane.id, preset.z)}
                              className={`py-1.5 rounded-lg text-[11px] font-bold tabular-nums cursor-pointer transition-all border ${
                                isPinned && Math.abs((selectedPlane.eaveHeightM ?? 2.7) - preset.z) < 0.08
                                  ? 'bg-cobalt text-white border-warning'
                                  : 'bg-paper hover:bg-raised text-ink-2 border-line'
                              }`}
                            >
                              {preset.label}
                            </button>
                          ))}
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              const parsed = parseFloat(planeEaveZDraft);
                              const targetZ = Number.isFinite(parsed) && parsed >= 0.5 ? parsed : currentPlaneEaveZ;
                              if (onUpdateEdgeEaveHeight && selectedPlane.eaveEdgeId) {
                                onUpdateEdgeEaveHeight(selectedPlane.eaveEdgeId, targetZ);
                              } else {
                                onUpdatePlaneEaveHeight?.(selectedPlane.id, targetZ);
                              }
                            }}
                            className="py-1.5 px-2 rounded-lg bg-warning-tint hover:bg-cobalt-hover-tint border border-warning/30 text-warning text-[11px] font-bold cursor-pointer tabular-nums"
                          >
                            {isPinned ? 'Update Pin' : `Pin ${currentPlaneEaveZ.toFixed(2)} m`}
                          </button>
                          <button
                            type="button"
                            disabled={!isPinned}
                            onClick={() => {
                              if (onUpdateEdgeEaveHeight && selectedPlane.eaveEdgeId) {
                                onUpdateEdgeEaveHeight(selectedPlane.eaveEdgeId, null);
                              } else {
                                onUpdatePlaneEaveHeight?.(selectedPlane.id, null);
                              }
                            }}
                            className={`py-1.5 px-2 rounded-lg border text-[11px] font-bold transition-colors ${
                              isPinned
                                ? 'bg-paper hover:bg-raised border-line text-ink cursor-pointer'
                                : 'bg-paper border-line text-muted cursor-not-allowed'
                            }`}
                          >
                            Clear Pin (Pitch-Ruled)
                          </button>
                        </div>
                      </div>
                    )}

                    {!isLockedView && (onApplyEaveHeightToFace || onApplyEaveHeightToLevel) && (
                      <div className="grid grid-cols-1 gap-1.5 pt-1">
                        {onApplyEaveHeightToFace && (
                          <button
                            type="button"
                            onClick={() =>
                              onApplyEaveHeightToFace(selectedPlane.id, selectedPlane.eaveHeightM ?? 2.7)
                            }
                            className="w-full py-1.5 px-2.5 rounded-lg bg-paper hover:bg-raised border border-warning/30 text-warning text-[11px] font-bold cursor-pointer transition-colors"
                          >
                            Pin all eaves on this face
                          </button>
                        )}
                        {onApplyEaveHeightToLevel && (
                          <button
                            type="button"
                            onClick={() =>
                              onApplyEaveHeightToLevel(
                                selectedPlane.levelId || activeLevelId,
                                selectedPlane.eaveHeightM ?? 2.7
                              )
                            }
                            className="w-full py-1.5 px-2.5 rounded-lg bg-paper hover:bg-raised border border-line text-ink text-[11px] font-bold cursor-pointer transition-colors"
                          >
                            Reset level plate uniformly (unpins eaves)
                          </button>
                        )}
                      </div>
                    )}

                {onUpdateEdgeWall && selectedPlane.eaveEdgeId && (() => {
                  const owningOutline =
                    levels.find((l) => l.id === (selectedPlane.levelId || activeLevelId))?.outline ||
                    outline;
                  const edgeObj = owningOutline?.edges.find((e) => e.id === selectedPlane.eaveEdgeId);
                  if (!edgeObj) return null;
                  const wallActive = isEdgeWallEnabled(edgeObj);
                  const setbackVal = getDefaultEdgeSetbackM(edgeObj);
                  return (
                    <div className="bg-paper p-2.5 rounded-xl border border-line space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="text-[11px] font-bold text-ink">Wall Below Eave</div>
                          <div className="text-[11px] text-muted">Sits under roof · Does not alter geometry</div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onUpdateEdgeWall(edgeObj.id, { hasWall: !wallActive })}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-all ${
                            wallActive
                              ? 'bg-cobalt text-white'
                              : 'bg-raised text-muted hover:text-ink border border-line'
                          }`}
                        >
                          {wallActive ? 'Wall ON' : 'Wall OFF'}
                        </button>
                      </div>
                      {wallActive && (
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="text-[11px] text-muted font-bold">Eave Width (m)</span>
                          <div className="flex items-center gap-1">
                            {[0, 0.45, 0.6].map((sb) => (
                              <button
                                key={sb}
                                type="button"
                                onClick={() => onUpdateEdgeWall(edgeObj.id, { eaveSetbackM: sb })}
                                className={`px-1.5 py-0.5 rounded-md text-[11px] font-mono font-bold cursor-pointer ${
                                  Math.abs(setbackVal - sb) < 0.02
                                    ? 'bg-cobalt text-white'
                                    : 'bg-raised hover:bg-sunken text-ink-2'
                                }`}
                              >
                                {sb === 0 ? '0 m' : `${sb} m`}
                              </button>
                            ))}
                            <input
                              type="number"
                              step="0.05"
                              min="0"
                              max="3"
                              value={planeSetbackDraft}
                              onFocus={(e) => {
                                focusedFieldRef.current = 'planeSetback';
                                e.currentTarget.select();
                              }}
                              onChange={(e) => setPlaneSetbackDraft(e.target.value)}
                              onBlur={() => {
                                focusedFieldRef.current = null;
                                const val = parseFloat(planeSetbackDraft);
                                if (Number.isFinite(val) && val >= 0) {
                                  const clamped = Math.min(3, +val.toFixed(2));
                                  onUpdateEdgeWall(edgeObj.id, { eaveSetbackM: clamped });
                                  setPlaneSetbackDraft(String(clamped));
                                } else {
                                  setPlaneSetbackDraft(String(setbackVal));
                                }
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
                                if (e.key === 'Escape') {
                                  focusedFieldRef.current = null;
                                  setPlaneSetbackDraft(String(setbackVal));
                                  (e.currentTarget as HTMLInputElement).blur();
                                }
                              }}
                              className="w-14 bg-surface border border-line rounded-md px-1.5 py-0.5 text-center text-ink font-mono font-bold text-[11px] tabular-nums focus:outline-hidden focus:border-cobalt"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}
                  </div>
                );
              })()}
            </>
          )}

          {/* 4. Geometry Dimensions (True Developed Size) */}
          <div className="bg-surface border border-line p-3.5 rounded-xl space-y-2">
            <div className="font-bold text-ink-2 text-[11px] uppercase tracking-wider">
              True Developed Dimensions
            </div>
            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <div className="bg-paper p-2.5 rounded-xl border border-line">
                <div className="text-[11px] text-muted">True Slope Run</div>
                <div className="font-mono font-bold text-ink text-sm sm:text-xs mt-0.5">
                  {selectedPlane.slopeLength?.toFixed(2) || '5.41'} m
                </div>
              </div>
              <div className="bg-paper p-2.5 rounded-xl border border-line">
                <div className="text-[11px] text-muted">Surface Area</div>
                <div className="font-mono font-bold text-ink text-sm sm:text-xs mt-0.5">
                  {selectedPlane.area?.toFixed(1) || '48.7'} m²
                </div>
              </div>
            </div>
          </div>

          {/* 5. Received Offcuts Feed */}
          {rxZones.length > 0 && (
            <div className="bg-surface border border-line p-3.5 rounded-xl space-y-2">
              <div className="font-bold text-ink-2 text-[11px] uppercase tracking-wider flex items-center justify-between">
                <span>Received Offcuts</span>
                <span className="text-[11px] font-mono text-ink-2">
                  {rxZones.reduce((acc, z) => acc + z.piecesCount, 0)} pieces
                </span>
              </div>
              <div className="space-y-1.5">
                {rxZones.map((z) => (
                  <div
                    key={z.id}
                    className="p-2.5 rounded-xl border flex items-center justify-between text-[11px]"
                    style={{
                      backgroundColor: z.softSourceColor,
                      borderColor: z.tintColor
                    }}
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className="w-2.5 h-2.5 rounded-full"
                        style={{ backgroundColor: z.sourceColor }}
                      />
                      <span className="font-bold text-ink">
                        From {z.sourceName}
                      </span>
                    </div>
                    <span className="font-mono font-bold text-ink bg-ink/40 px-1.5 py-0.5 rounded text-[11px]">
                      {z.piecesCount} pcs
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      ) : selectedWallFacet ? (() => {
        const selMetrics = computeWallFacetMetrics(selectedWallFacet);
        const selPrim = getFacetPrimaryDisplayCladding(selectedWallFacet);
        const selRoofMatch = resolveRoofTopForWallFacet(selectedWallFacet, levels, planes);
        const isRet = returnFacetIdSet.has(selectedWallFacet.id);
        return (
          <div className="space-y-3">
            <div className="bg-surface border border-line p-3.5 rounded-xl space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span
                    className="w-6 h-6 rounded-lg flex items-center justify-center font-mono font-bold text-xs text-ink border border-line shrink-0"
                    style={{ backgroundColor: getWallCladdingMeta(selPrim).hex }}
                  >
                    {selectedWallFacet.code}
                  </span>
                  <span className="font-bold text-sm text-ink">
                    Wall Face {selectedWallFacet.code}{isRet ? ' (Return)' : ''}
                  </span>
                </div>
                <button
                  onClick={() => onSelectWallFacet?.(null)}
                  className="text-[11px] font-bold text-cobalt hover:text-cobalt cursor-pointer"
                >
                  All Faces
                </button>
              </div>
              <div className="text-[11px] font-mono text-muted tabular-nums">
                {selectedWallFacet.lengthM.toFixed(2)} m L × {selectedWallFacet.heightM.toFixed(2)} m H ·{' '}
                {selMetrics.netCladdingAreaM2.toFixed(2)} m² net
                {(selectedWallFacet.bottomZ ?? 0) > 0.08 && (
                  <span className="text-warning">
                    {' '}
                    · Step {(selectedWallFacet.bottomZ ?? 0).toFixed(2)} m→{selectedWallFacet.topZ.toFixed(2)} m
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className={selectedWallFacet.heightSource === 'roof' ? 'text-cobalt font-bold' : 'text-muted font-bold'}>
                  Height: {selectedWallFacet.heightSource === 'roof' ? 'From Roof Eave' : 'Manual'}
                  {selectedWallFacet.bodyId ? ` · ${selectedWallFacet.bodyId}` : ''}
                </span>
                {selectedWallFacet.underlay && (
                  <span className="text-success font-bold">
                    Underlay attached
                  </span>
                )}
              </div>
              {(!isLockedView || onOpenWallElevation) && (
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  {onOpenWallElevation && (
                    <button
                      type="button"
                      onClick={() => {
                        onOpenWallElevation(selectedWallFacet.id);
                        if (isMobile) onClose();
                      }}
                      className="px-2.5 py-1 rounded-lg bg-warning-tint hover:bg-cobalt-hover-tint text-warning border border-warning/30 text-[11px] font-bold cursor-pointer whitespace-nowrap flex items-center gap-1"
                    >
                      <Building2 className="w-3 h-3" />
                      <span>Openings &amp; Elevation ({selectedWallFacet.openings.length})</span>
                    </button>
                  )}
                  {!isLockedView && onChangeSelectedWallFacetIds && wallFacets.length >= 2 && (
                    <button
                      type="button"
                      onClick={() => onChangeSelectedWallFacetIds(wallFacets.map((f) => f.id))}
                      className="px-2.5 py-1 rounded-lg bg-cobalt-tint hover:bg-cobalt-tint text-cobalt border border-line-strong text-[11px] font-bold cursor-pointer whitespace-nowrap"
                    >
                      Batch ({wallFacets.length} walls)
                    </button>
                  )}
                </div>
              )}
              {!isLockedView && onUpdateWallFacet && (() => {
                const curKind = getWallFacetKind(selectedWallFacet);
                return (
                  <div className="pt-1.5 border-t border-line space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-muted uppercase tracking-wider">
                        Wall Role
                      </span>
                      <select
                        value={curKind}
                        onChange={(e) =>
                          onUpdateWallFacet(
                            updateWallFacetKind(selectedWallFacet, e.target.value as WallFacetKind)
                          )
                        }
                        className="bg-paper border border-line rounded-lg px-2 py-1 text-[11px] font-bold text-ink focus:outline-hidden focus:border-cobalt"
                      >
                        {WALL_FACET_KIND_OPTIONS.map((opt) => (
                          <option key={opt.kind} value={opt.kind}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    {curKind === 'parapet' && (
                      <div className="flex items-center justify-between gap-2 bg-cobalt-tint border border-line rounded-xl px-2.5 py-1.5 text-[11px]">
                        <label className="flex items-center gap-1.5 text-ink-2 font-bold cursor-pointer">
                          <input
                            type="checkbox"
                            checked={selectedWallFacet.hasCopingFlashing !== false}
                            onChange={(e) =>
                              onUpdateWallFacet({
                                ...selectedWallFacet,
                                hasCopingFlashing: e.target.checked
                              })
                            }
                            className="accent-cobalt"
                          />
                          <span>Parapet Coping Cap</span>
                        </label>
                        <div className="flex items-center gap-1">
                          <span className="text-[11px] text-ink-2">H</span>
                          <input
                            type="number"
                            step="0.05"
                            min="0.4"
                            max="8"
                            value={parapetHDraft}
                            onFocus={(e) => {
                              focusedFieldRef.current = 'parapetH';
                              e.currentTarget.select();
                            }}
                            onChange={(e) => setParapetHDraft(e.target.value)}
                            onBlur={() => {
                              focusedFieldRef.current = null;
                              const val = parseFloat(parapetHDraft);
                              if (Number.isFinite(val) && val >= 0.4) {
                                const clamped = Math.min(8, +val.toFixed(2));
                                onUpdateWallFacet(
                                  updateWallFacetKind(selectedWallFacet, 'parapet', {
                                    parapetHeightM: clamped
                                  })
                                );
                                setParapetHDraft(String(clamped));
                              } else {
                                setParapetHDraft(String(+selectedWallFacet.heightM.toFixed(2)));
                              }
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
                              if (e.key === 'Escape') {
                                focusedFieldRef.current = null;
                                setParapetHDraft(String(+selectedWallFacet.heightM.toFixed(2)));
                                (e.currentTarget as HTMLInputElement).blur();
                              }
                            }}
                            className="w-14 bg-surface border border-line rounded px-1.5 py-0.5 text-right font-mono font-bold text-ink text-[11px] tabular-nums"
                          />
                          <span className="text-[11px] text-ink-2">m</span>
                        </div>
                      </div>
                    )}
                    {curKind !== 'parapet' && (
                      <div className="flex items-center justify-between gap-2 bg-paper border border-line rounded-xl px-2.5 py-1.5 text-[11px]">
                        <span className="text-[11px] font-bold text-muted uppercase tracking-wider">
                          Wall Height
                        </span>
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            step="0.05"
                            min="0.4"
                            max="12"
                            value={wallHDraft}
                            onFocus={(e) => {
                              focusedFieldRef.current = 'wallH';
                              e.currentTarget.select();
                            }}
                            onChange={(e) => setWallHDraft(e.target.value)}
                            onBlur={() => {
                              focusedFieldRef.current = null;
                              const val = parseFloat(wallHDraft);
                              if (Number.isFinite(val) && val >= 0.4) {
                                const h = +Math.max(0.4, Math.min(12, val)).toFixed(2);
                                const nextBase = { lengthM: selectedWallFacet.lengthM, heightM: h };
                                onUpdateWallFacet({
                                  ...selectedWallFacet,
                                  heightM: h,
                                  topZ: +(selectedWallFacet.bottomZ + h).toFixed(3),
                                  heightSource: 'manual',
                                  roofProfile: undefined,
                                  openings: selectedWallFacet.openings.map((op) =>
                                    clampWallOpeningToFacet(nextBase, op)
                                  ),
                                  regions: selectedWallFacet.regions
                                    ? selectedWallFacet.regions.map((r) =>
                                        clampWallRegionToFacet(nextBase, r)
                                      )
                                    : undefined
                                });
                                setWallHDraft(String(h));
                              } else {
                                setWallHDraft(String(+selectedWallFacet.heightM.toFixed(2)));
                              }
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
                              if (e.key === 'Escape') {
                                focusedFieldRef.current = null;
                                setWallHDraft(String(+selectedWallFacet.heightM.toFixed(2)));
                                (e.currentTarget as HTMLInputElement).blur();
                              }
                            }}
                            className="w-16 bg-surface border border-line rounded px-1.5 py-0.5 text-right font-mono font-bold text-ink text-[11px] tabular-nums focus:outline-hidden focus:border-cobalt"
                          />
                          <span className="text-[11px] text-muted">m</span>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}
              {!isLockedView && selRoofMatch && onUpdateWallFacet && getWallFacetKind(selectedWallFacet) !== 'parapet' && getWallFacetKind(selectedWallFacet) !== 'wing' && getWallFacetKind(selectedWallFacet) !== 'secondary' && (
                <button
                  type="button"
                  onClick={() =>
                    onUpdateWallFacet(fitWallFacetTopToRoof(selectedWallFacet, levels, planes))
                  }
                  className="w-full py-1.5 px-2.5 rounded-xl bg-cobalt-tint hover:bg-cobalt-tint border border-line-strong text-cobalt text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  <span>Fit Top to Roof ({selRoofMatch.topZ.toFixed(2)} m Z)</span>
                </button>
              )}
              {selectedWallFacet.openings.length >= 2 &&
                selectedWallFacet.openings.some(
                  (op) => findOpeningOverlaps(selectedWallFacet, op, op.id).hasOverlap
                ) && (
                  <div className="bg-danger-tint border border-danger/30 rounded-xl px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px] text-danger font-bold">
                    <span className="flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 text-danger shrink-0" />
                      <span>Overlapping openings detected</span>
                    </span>
                  </div>
                )}
            </div>

            <div className="bg-surface border border-line p-3.5 rounded-xl space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-ink-2 uppercase tracking-wider">
                  {selectedWallFacet.regions && selectedWallFacet.regions.length > 1
                    ? `Mixed Cladding (${selectedWallFacet.regions.length})`
                    : 'Cladding Material'}
                </span>
                {!isLockedView && onUpdateWallFacet && (
                  <div className="flex items-center gap-1 flex-wrap justify-end">
                    {selectedWallFacet.detailConfirmed === false &&
                      selectedWallFacet.claddingType !== 'none' && (
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateWallFacet({
                              ...selectedWallFacet,
                              detailConfirmed: true,
                              derivedDefaultCladding: undefined
                            })
                          }
                          className="px-2 py-0.5 rounded-lg bg-cobalt hover:bg-cobalt-hover text-[11px] font-bold text-white cursor-pointer whitespace-nowrap"
                          title="Confirm defaulted cladding choice"
                        >
                          Confirm
                        </button>
                      )}
                    {selectedWallFacet.regions && selectedWallFacet.regions.length > 0 ? (
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateWallFacet({ ...selectedWallFacet, regions: undefined })
                        }
                        className="px-2 py-0.5 rounded-lg bg-paper hover:bg-raised border border-line text-[11px] font-bold text-ink-2 cursor-pointer whitespace-nowrap"
                      >
                        Single
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateWallFacet({
                              ...selectedWallFacet,
                              detailConfirmed: true,
                              derivedDefaultCladding: undefined,
                              regions: createHorizontalDadoSplit(
                                selectedWallFacet,
                                Math.min(1.2, selectedWallFacet.heightM * 0.45)
                              )
                            })
                          }
                          className="px-2 py-0.5 rounded-lg bg-paper hover:bg-raised border border-line text-[11px] font-bold text-cobalt cursor-pointer whitespace-nowrap"
                        >
                          Dado
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateWallFacet({
                              ...selectedWallFacet,
                              detailConfirmed: true,
                              derivedDefaultCladding: undefined,
                              regions: createHorizontalBandSplit(selectedWallFacet)
                            })
                          }
                          className="px-2 py-0.5 rounded-lg bg-paper hover:bg-raised border border-line text-[11px] font-bold text-cobalt cursor-pointer whitespace-nowrap"
                        >
                          3-Band
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateWallFacet({
                              ...selectedWallFacet,
                              detailConfirmed: true,
                              derivedDefaultCladding: undefined,
                              regions: createVerticalBaySplit(selectedWallFacet)
                            })
                          }
                          className="px-2 py-0.5 rounded-lg bg-paper hover:bg-raised border border-line text-[11px] font-bold text-ink-2 cursor-pointer whitespace-nowrap"
                        >
                          Bay
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>

              {selectedWallFacet.regions && selectedWallFacet.regions.length > 1 ? (
                <div className="space-y-1.5">
                  {selMetrics.regionBreakdown.map((rb, idx) => (
                    <div
                      key={rb.regionId || idx}
                      className="flex items-center justify-between gap-2 bg-paper border border-line rounded-xl px-2.5 py-1.5 text-[11px]"
                    >
                      <span className="font-bold text-ink truncate">
                        {rb.label || `Zone ${idx + 1}`}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <select
                          disabled={isLockedView || !onUpdateWallFacet || !rb.regionId}
                          value={rb.claddingType}
                          onChange={(e) => {
                            if (!onUpdateWallFacet || !selectedWallFacet.regions) return;
                            onUpdateWallFacet({
                              ...selectedWallFacet,
                              detailConfirmed: true,
                              derivedDefaultCladding: undefined,
                              regions: selectedWallFacet.regions.map((r) =>
                                r.id === rb.regionId
                                  ? { ...r, claddingType: e.target.value as WallCladdingType }
                                  : r
                              )
                            });
                          }}
                          className="bg-surface border border-line rounded-lg px-1.5 py-0.5 text-[11px] font-bold text-ink cursor-pointer disabled:opacity-60"
                        >
                          {WALL_CLADDING_OPTIONS.map((opt) => (
                            <option key={opt.type} value={opt.type}>
                              {opt.shortLabel}
                            </option>
                          ))}
                        </select>
                        <span className="font-mono font-bold text-success tabular-nums">
                          {rb.netAreaM2.toFixed(1)} m²
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-1.5">
                  {WALL_CLADDING_OPTIONS.map((opt) => {
                    const active = selectedWallFacet.claddingType === opt.type;
                    return (
                      <button
                        key={opt.type}
                        type="button"
                        disabled={isLockedView || !onUpdateWallFacet}
                        onClick={() =>
                          onUpdateWallFacet?.({
                            ...selectedWallFacet,
                            claddingType: opt.type as WallCladdingType,
                            detailConfirmed: opt.type !== 'none',
                            derivedDefaultCladding: undefined
                          })
                        }
                        className={`px-2 py-1.5 rounded-xl border text-left text-[11px] font-bold flex items-center gap-2 cursor-pointer transition-colors disabled:opacity-60 ${
                          active
                            ? 'bg-cobalt-tint border-cobalt text-ink'
                            : 'bg-paper border-line text-ink-2 hover:border-line'
                        }`}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-xs shrink-0 border border-line"
                          style={{ backgroundColor: opt.hex }}
                        />
                        <span className="truncate">{opt.shortLabel}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2 text-xs tabular-nums">
              <div className="bg-surface border border-line p-2.5 rounded-xl">
                <div className="text-[11px] text-muted font-bold uppercase">Gross</div>
                <div className="font-mono font-bold text-ink mt-0.5">
                  {selMetrics.grossAreaM2.toFixed(1)} m²
                </div>
              </div>
              <div className="bg-surface border border-line p-2.5 rounded-xl">
                <div className="text-[11px] text-muted font-bold uppercase">Openings</div>
                <div className="font-mono font-bold text-warning mt-0.5">
                  {selectedWallFacet.openings.length} pcs
                </div>
              </div>
              <div className="bg-surface border border-line p-2.5 rounded-xl">
                <div className="text-[11px] text-muted font-bold uppercase">Net Wall</div>
                <div className="font-mono font-bold text-success mt-0.5">
                  {selMetrics.netCladdingAreaM2.toFixed(1)} m²
                </div>
              </div>
            </div>

            {onOpenWallElevation && (
              <button
                type="button"
                onClick={() => {
                  onOpenWallElevation(selectedWallFacet.id);
                  if (isMobile) onClose();
                }}
                className="w-full py-2.5 px-3.5 rounded-xl bg-cobalt hover:bg-cobalt-hover text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Building2 className="w-3.5 h-3.5" />
                <span>Open Elevation Workbench</span>
              </button>
            )}
          </div>
        );
      })() : (
        /* Project Overview when nothing is clicked */
        <div className="space-y-3">
          <div className="bg-surface border border-line p-3.5 rounded-xl space-y-1.5">
            <div className="font-bold text-sm text-ink flex items-center justify-between">
              <span>Roof Summary</span>
              <span className="text-[11px] font-mono text-cobalt">
                {planes.length} Areas
              </span>
            </div>
            <p className="text-[11px] text-muted">
              {isLockedView
                ? 'Tap any roof face on the plan to inspect sheet runs, pitch, and offcut transfers.'
                : 'Tap any roof area on the plan or below to edit pitch, direction, and offcut routing.'}
            </p>
          </div>

          {/* Takeoff Completeness Gate & Action Prompts */}
          {completenessReport && (
            <div
              className={`border p-3.5 rounded-xl space-y-2 ${
                completenessReport.isComplete
                  ? 'bg-success-tint border-success/30'
                  : 'bg-warning-tint border-warning/30'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider">
                  {completenessReport.isComplete ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-success" />
                      <span className="text-success">Takeoff Complete</span>
                    </>
                  ) : (
                    <>
                      <AlertTriangle className="w-3.5 h-3.5 text-warning" />
                      <span className="text-warning">
                        Needs Review ({completenessReport.totalIssuesCount})
                      </span>
                    </>
                  )}
                </div>
                {completenessReport.undetailedReturnsCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-danger-tint border border-danger/30 text-danger text-[11px] font-bold">
                    {completenessReport.undetailedReturnsCount} ret
                  </span>
                )}
              </div>

              {!completenessReport.isComplete && (
                <>
                  <div className="flex flex-wrap gap-1.5 text-[11px] font-bold">
                    {completenessReport.undetailedWallsCount > 0 && (
                      <span className="px-2 py-0.5 rounded-md bg-warning-tint text-warning border border-warning/30">
                        {completenessReport.undetailedWallsCount} Undetailed Walls
                      </span>
                    )}
                    {completenessReport.unassignedFlashingsCount > 0 && (
                      <span className="px-2 py-0.5 rounded-md bg-cobalt-tint text-cobalt border border-line-strong">
                        {completenessReport.unassignedFlashingsCount} Flashings
                      </span>
                    )}
                    {completenessReport.incompletePlanesCount > 0 && (
                      <span className="px-2 py-0.5 rounded-md bg-danger-tint text-danger border border-danger/30">
                        {completenessReport.incompletePlanesCount} Planes
                      </span>
                    )}
                  </div>
                  <div className="space-y-1 max-h-36 overflow-y-auto pr-0.5">
                    {completenessReport.issues.slice(0, 6).map((issue) => (
                      <button
                        key={issue.id}
                        type="button"
                        onClick={() => onJumpToCompletenessIssue?.(issue)}
                        className="w-full text-left px-2.5 py-1.5 min-h-11 rounded-xl bg-paper hover:bg-raised border border-line flex items-center justify-between gap-2 text-[11px] cursor-pointer transition-colors"
                      >
                        <span className="text-ink truncate font-medium">{issue.title}</span>
                        <span className="text-cobalt font-bold text-[11px] shrink-0">Fix →</span>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}

          {layout && (
            <div className="grid grid-cols-2 gap-2 text-xs tabular-nums">
              <div className="bg-surface border border-line p-3 rounded-xl">
                <div className="text-[11px] text-muted uppercase font-bold">Total Area</div>
                <div className="text-base font-bold text-ink font-mono mt-0.5">
                  {layout.totalRoofArea.toFixed(1)} m²
                </div>
              </div>
              <div className="bg-surface border border-line p-3 rounded-xl">
                <div className="text-[11px] text-muted uppercase font-bold">Ordered Sheets</div>
                <div className="text-base font-bold text-cobalt font-mono mt-0.5">
                  {layout.parents.length} sht · {layout.totalOrderedMetres.toFixed(1)} m
                </div>
              </div>
              <div className="bg-surface border border-line p-3 rounded-xl">
                <div className="text-[11px] text-muted uppercase font-bold">Sheet Yield</div>
                <div className="text-base font-bold text-ink font-mono mt-0.5">
                  {100 - layout.wastePercent}%
                </div>
                <div className="text-[11px] text-muted">
                  {layout.wastePercent}% true waste · {layout.keptSpareCount ?? 0} spares kept
                </div>
              </div>
              {isInstalling ? (
                <div className="bg-surface border border-line p-3 rounded-xl">
                  <div className="text-[11px] text-muted uppercase font-bold">Repressed Offcuts</div>
                  <div className="text-base font-bold text-success font-mono mt-0.5">
                    {layout.totalOffcutsReused} pcs
                  </div>
                </div>
              ) : (
                <div className="bg-surface border border-line p-3 rounded-xl">
                  <div className="text-[11px] text-muted uppercase font-bold">Repress Saved</div>
                  <div className="text-base font-bold text-success font-mono mt-0.5">
                    +{layout.savedMetres} m ({layout.totalOffcutsReused} pcs)
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Roof Tiers / Z-Axis Elevation Levels */}
          {levels.length > 0 && (
            <div className="bg-surface border border-line p-3.5 rounded-xl space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-ink-2 uppercase tracking-wider">
                  <Layers className="w-3.5 h-3.5 text-warning" />
                  <span>Roof Tiers &amp; Eave Z ({levels.length})</span>
                </div>
                {!isLockedView && onAddLevel && (
                  <button
                    onClick={onAddLevel}
                    className="px-2.5 py-1 min-h-11 rounded-lg bg-warning-tint hover:bg-cobalt-hover-tint text-warning border border-warning/30 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Add Tier</span>
                  </button>
                )}
              </div>

              <div className="space-y-1.5">
                {(() => {
                  const orderedLevels: RoofLevel[] = [];
                  const seenIds = new Set<string>();
                  for (const lvl of levels) {
                    if (lvl.parentLevelId) continue;
                    if (!seenIds.has(lvl.id)) {
                      orderedLevels.push(lvl);
                      seenIds.add(lvl.id);
                    }
                    for (const child of levels) {
                      if (child.parentLevelId === lvl.id && !seenIds.has(child.id)) {
                        orderedLevels.push(child);
                        seenIds.add(child.id);
                      }
                    }
                  }
                  for (const lvl of levels) {
                    if (!seenIds.has(lvl.id)) {
                      orderedLevels.push(lvl);
                      seenIds.add(lvl.id);
                    }
                  }
                  return orderedLevels.map((lvl) => {
                    const isFocused = activeLevelId === lvl.id;
                    const isChildWing = Boolean(lvl.parentLevelId);
                    return (
                      <div
                        key={lvl.id}
                        className={`p-2 rounded-xl border flex items-center justify-between gap-2 transition-colors ${
                          isChildWing ? 'ml-3 pl-2.5 border-l-2 border-l-amber-500/50' : ''
                        } ${
                          isFocused
                            ? 'bg-warning-tint border-warning/30'
                            : 'bg-paper border-line'
                        }`}
                      >
                        <button
                          onClick={() => onSelectLevel?.(lvl.id)}
                          className="flex items-center gap-2 text-left min-w-0 flex-1 cursor-pointer"
                        >
                          <span className="px-1.5 py-0.5 rounded bg-raised text-warning font-mono font-bold text-[11px] shrink-0">
                            {lvl.code}
                          </span>
                          {isChildWing && (
                            <span className="px-1 py-0.5 rounded bg-warning-tint text-warning border border-warning/30 font-bold text-[11px] uppercase tracking-wide shrink-0">
                              Wing
                            </span>
                          )}
                          <span className="font-bold text-ink truncate text-[11px]">
                            {lvl.name}
                          </span>
                        </button>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-[11px] text-muted font-bold">Z</span>
                          {isLockedView ? (
                            <span className="font-mono font-bold text-ink text-[11px] tabular-nums">
                              {lvl.eaveHeightM.toFixed(2)} m
                            </span>
                          ) : (
                            <>
                              <input
                                type="number"
                                step="0.1"
                                min="0.5"
                                max="15"
                                value={levelZDrafts[lvl.id] ?? String(+lvl.eaveHeightM.toFixed(2))}
                                onFocus={(e) => {
                                  focusedFieldRef.current = `lvlZ:${lvl.id}`;
                                  e.currentTarget.select();
                                }}
                                onChange={(e) =>
                                  setLevelZDrafts((prev) => ({ ...prev, [lvl.id]: e.target.value }))
                                }
                                onBlur={() => {
                                  focusedFieldRef.current = null;
                                  const raw = levelZDrafts[lvl.id] ?? '';
                                  const val = parseFloat(raw);
                                  if (Number.isFinite(val) && val >= 0.5 && onUpdateLevelHeight) {
                                    const clamped = Math.min(15, +val.toFixed(2));
                                    onUpdateLevelHeight(lvl.id, clamped);
                                    setLevelZDrafts((prev) => ({ ...prev, [lvl.id]: String(clamped) }));
                                  } else {
                                    setLevelZDrafts((prev) => ({
                                      ...prev,
                                      [lvl.id]: String(+lvl.eaveHeightM.toFixed(2))
                                    }));
                                  }
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
                                  if (e.key === 'Escape') {
                                    focusedFieldRef.current = null;
                                    setLevelZDrafts((prev) => ({
                                      ...prev,
                                      [lvl.id]: String(+lvl.eaveHeightM.toFixed(2))
                                    }));
                                    (e.currentTarget as HTMLInputElement).blur();
                                  }
                                }}
                                className="w-16 bg-surface border border-line rounded-lg px-2 py-1 text-ink font-mono font-bold text-[11px] tabular-nums text-right focus:outline-hidden focus:border-warning"
                              />
                              <span className="text-[11px] text-muted">m</span>
                              {levels.length > 1 && onDeleteLevel && (
                                <button
                                  onClick={() => onDeleteLevel(lvl.id)}
                                  className="p-1 text-muted hover:text-danger cursor-pointer"
                                  title="Remove Tier"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    );
                  });
                })()}
              </div>
            </div>
          )}

          {/* Organized Roof Style & Perimeter Facets (Hip / Gable / Wall) */}
          <div className="bg-surface border border-line p-3.5 rounded-xl space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="text-[11px] font-bold text-ink-2 uppercase tracking-wider">
                Facets, Walls &amp; Gables
              </div>
              <div className="flex items-center gap-1.5 flex-wrap justify-end">
                {isFacesDirty && (
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-warning-tint text-warning border border-warning/30">
                    Faces stale — click Build Faces
                  </span>
                )}
                {!isLockedView && onBuildFacesFromClassification && outline && outline.edges.length >= 3 && (
                  <button
                    type="button"
                    onClick={onBuildFacesFromClassification}
                    className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-success-tint hover:bg-success-tint text-success border border-success/30 cursor-pointer"
                    title="Build missing roof faces from classified edges & lines"
                  >
                    Build Faces
                  </button>
                )}
                {outline && outline.edges.length > 0 && (() => {
                  const vergeCount = outline.edges.filter((e) => isGableEdgeType(e.type)).length;
                  const wallCount = outline.edges.filter((e) => e.type === 'wall' || e.type === 'apron').length;
                  const ridgeEdgeCount = outline.edges.filter((e) => e.type === 'ridge').length;
                  const modeLabel =
                    ridgeEdgeCount > 0
                      ? 'Monopitch'
                      : wallCount > 0
                      ? 'Terraced / Wall'
                      : vergeCount === 0
                      ? 'Hipped'
                      : vergeCount >= 2 && planes.length <= 2
                      ? 'Gable'
                      : 'Mixed';
                  return (
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-raised text-cobalt border border-line">
                      {modeLabel}
                    </span>
                  );
                })()}
              </div>
            </div>

            {(() => {
              const activeSkel = levels.find((l) => l.id === activeLevelId)?.skeleton ?? skeleton;
              const hasStructuralSkel = activeSkel.some((s) =>
                ['ridge', 'hip', 'valley', 'barge', 'rake'].includes(s.suggestedType)
              );
              if (
                isLockedView ||
                !onApplyRoofStylePreset ||
                !outline ||
                outline.edges.length < 3 ||
                hasStructuralSkel
              ) {
                return null;
              }
              return (
                <div className="grid grid-cols-3 gap-1.5 p-1 bg-paper rounded-xl border border-line">
                  <button
                    type="button"
                    onClick={() => onApplyRoofStylePreset('hipped')}
                    className={`py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                      outline.edges.every((e) => e.type === 'outline')
                        ? 'bg-cobalt text-white shadow-none'
                        : 'text-muted hover:text-ink'
                    }`}
                  >
                    Hip
                  </button>
                  <button
                    type="button"
                    onClick={() => onApplyRoofStylePreset('gable')}
                    className={`py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                      outline.edges.some((e) => isGableEdgeType(e.type)) &&
                      !outline.edges.some((e) => e.type === 'ridge')
                        ? 'bg-cobalt text-white shadow-none'
                        : 'text-muted hover:text-ink'
                    }`}
                  >
                    Gable
                  </button>
                  <button
                    type="button"
                    onClick={() => onApplyRoofStylePreset('mono')}
                    className={`py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                      outline.edges.some((e) => e.type === 'ridge')
                        ? 'bg-cobalt text-white shadow-none'
                        : 'text-muted hover:text-ink'
                    }`}
                  >
                    Mono
                  </button>
                </div>
              );
            })()}

            <div className="space-y-1">
              {outline && outline.edges.length > 0
                ? outline.edges.map((edge, idx) => {
                    const matchedPlane = planes.find((p) => p.eaveEdgeId === edge.id);
                    const isGable = isGableEdgeType(edge.type);
                    const isApron = edge.type === 'apron';
                    const isWall = edge.type === 'wall';
                    const isRidgeEdge = edge.type === 'ridge';
                    const edgeLen = dist(edge.from, edge.to).toFixed(1);
                    const pinnedZ = getPinnedEdgeHeightM(edge);
                    const isEdgePinned = pinnedZ !== null;
                    const resolvedZ = pinnedZ ?? matchedPlane?.eaveHeightM ?? 2.7;
                    const edgeZ = resolvedZ.toFixed(isEdgePinned ? 2 : 1);
                    const hasEdgeConflict = eaveHeightConflicts.some((c) => c.edgeIds.includes(edge.id));
                    return (
                      <div
                        key={edge.id}
                        className={`flex items-center justify-between gap-2 p-1.5 pl-2.5 rounded-xl border transition-colors ${
                          hasEdgeConflict
                            ? 'bg-danger-tint border-danger/30'
                            : isEdgePinned
                            ? 'bg-warning-tint border-warning/30 hover:border-warning/30'
                            : 'bg-paper border-line hover:border-line'
                        }`}
                      >
                        <button
                          onClick={() => matchedPlane && onSelectPlane(matchedPlane.id)}
                          disabled={!matchedPlane}
                          className={`flex items-center gap-2 text-left min-w-0 flex-1 ${
                            matchedPlane ? 'cursor-pointer' : 'cursor-default opacity-85'
                          }`}
                        >
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{
                              backgroundColor: isRidgeEdge
                                ? '#ef4444'
                                : isWall || isApron
                                ? '#f59e0b'
                                : isGable
                                ? '#818cf8'
                                : matchedPlane?.color || '#3b82f6'
                            }}
                          />
                          <span className="font-bold text-ink truncate text-xs tabular-nums">
                            {matchedPlane
                              ? `${matchedPlane.code} · `
                              : isWall
                              ? 'Wall · '
                              : isApron
                              ? 'Apron · '
                              : isRidgeEdge
                              ? 'High Ridge · '
                              : `Side ${idx + 1} · `}
                            {edgeLen} m
                          </span>
                          <span
                            className={`font-mono text-[11px] tabular-nums shrink-0 ${
                              hasEdgeConflict
                                ? 'text-danger font-bold'
                                : isEdgePinned
                                ? 'text-warning font-bold'
                                : 'text-muted'
                            }`}
                          >
                            {isEdgePinned ? `Pin ${edgeZ} m` : `Z:${edgeZ} m`}
                          </span>
                        </button>

                        {!isLockedView && (
                          <div className="flex items-center gap-1 shrink-0 flex-wrap justify-end">
                            {(onSetEdgeMode || onToggleEdgeGable) && (
                              <div className="flex items-center bg-surface rounded-lg p-0.5 border border-line">
                                <button
                                  type="button"
                                  onClick={() =>
                                    onSetEdgeMode
                                      ? onSetEdgeMode(edge.id, 'hipped')
                                      : onToggleEdgeGable?.(edge.id, 'hipped')
                                  }
                                  className={`px-1.5 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                                    !isGable && !isWall && !isApron && !isRidgeEdge
                                      ? 'bg-success-tint text-ink'
                                      : 'text-muted hover:text-ink-2'
                                  }`}
                                >
                                  Eave
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onSetEdgeMode
                                      ? onSetEdgeMode(edge.id, 'gable')
                                      : onToggleEdgeGable?.(edge.id, 'gable')
                                  }
                                  className={`px-1.5 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                                    isGable
                                      ? 'bg-cobalt text-white'
                                      : 'text-muted hover:text-ink-2'
                                  }`}
                                >
                                  Gab
                                </button>
                                {onSetEdgeMode && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => onSetEdgeMode(edge.id, 'wall')}
                                      className={`px-1.5 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                                        isWall
                                          ? 'bg-cobalt text-white'
                                          : 'text-muted hover:text-ink-2'
                                      }`}
                                    >
                                      Wall
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => onSetEdgeMode(edge.id, 'apron')}
                                      className={`px-1.5 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                                        isApron
                                          ? 'bg-cobalt text-white'
                                          : 'text-muted hover:text-ink-2'
                                      }`}
                                    >
                                      Apron
                                    </button>
                                  </>
                                )}
                              </div>
                            )}
                            {onUpdateEdgeEaveHeight && edge.type === 'outline' && (
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateEdgeEaveHeight(edge.id, isEdgePinned ? null : resolvedZ)
                                }
                                title={isEdgePinned ? 'Clear Eave Height Pin' : 'Pin Current Eave Height'}
                                className={`px-1.5 py-1 rounded-lg text-[11px] font-bold border transition-all cursor-pointer ${
                                  isEdgePinned
                                    ? 'bg-warning-tint text-warning border-warning/30 hover:bg-cobalt-hover-tint'
                                    : 'bg-surface text-muted hover:text-ink border-line'
                                }`}
                              >
                                {isEdgePinned ? 'Unpin' : 'Pin'}
                              </button>
                            )}
                            {onUpdateEdgeWall && (
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateEdgeWall(edge.id, { hasWall: !isEdgeWallEnabled(edge) })
                                }
                                title="Toggle Wall Below Roof Edge"
                                className={`px-1.5 py-1 rounded-lg text-[11px] font-bold border transition-all cursor-pointer ${
                                  isEdgeWallEnabled(edge)
                                    ? 'bg-cobalt text-white border-warning'
                                    : 'bg-surface text-muted hover:text-ink-2 border-line'
                                }`}
                              >
                                Below
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                : planes.map((p) => (
                    <button
                      key={p.id}
                      onClick={() => onSelectPlane(p.id)}
                      className="w-full text-left p-2.5 rounded-xl hover:bg-raised active:bg-raised flex items-center justify-between text-xs transition-colors cursor-pointer border border-transparent hover:border-line"
                    >
                      <div className="flex items-center gap-2">
                        <span
                          aria-hidden="true"
                          className="rounded-sm shrink-0 border border-line"
                          style={{ width: `${FACE_SWATCH_PX}px`, height: `${FACE_SWATCH_PX}px`, backgroundColor: faceHexFor(p.color) }}
                        />
                        <span className="font-bold text-ink">
                          {p.code}: {p.name || 'Section'}
                        </span>
                      </div>
                      <span className="font-mono text-muted text-[11px]">{formatAngleDeg(p.pitchDeg)}</span>
                    </button>
                  ))}
            </div>

            {outline && (outline.holes?.length ?? 0) > 0 && (
              <div className="pt-2 border-t border-line space-y-1">
                <div className="text-[11px] font-bold uppercase tracking-wider text-warning">
                  Courtyard Voids ({outline.holes!.length}) — Not Sheeted
                </div>
                {outline.holes!.map((hole, hIdx) => {
                  const perim = hole.edges.reduce((acc, e) => acc + dist(e.from, e.to), 0);
                  return (
                    <div
                      key={hole.id}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-paper border border-warning/30 text-[11px]"
                    >
                      <span className="font-bold text-ink-2">
                        {hole.name || `Courtyard Void ${hIdx + 1}`}
                      </span>
                      <span className="font-mono text-muted text-[11px] tabular-nums">
                        {hole.edges.length} walls · {perim.toFixed(1)} m perim
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Added Features & Pitch Breaks Quick List */}
          {(assets.length > 0 || pitchBreaks.length > 0) && (
            <div className="bg-surface border border-line p-3.5 rounded-xl space-y-2">
              <div className="text-[11px] font-bold text-muted uppercase tracking-wider">
                Roof Features ({assets.length + pitchBreaks.length})
              </div>
              <div className="space-y-1">
                {assets.map((a) => (
                  <button
                    key={a.id}
                    onClick={() => onSelectAsset?.(a.id)}
                    className="w-full text-left p-2 rounded-xl hover:bg-raised flex items-center justify-between text-xs cursor-pointer"
                  >
                    <span className="font-bold text-cobalt">
                      {a.label || a.type.replace('_', ' ')}
                    </span>
                    <span className="font-mono text-muted text-[11px] tabular-nums">
                      {a.widthM.toFixed(1)}×{a.depthM.toFixed(1)} m
                    </span>
                  </button>
                ))}
                {pitchBreaks.map((pb) => (
                  <button
                    key={pb.id}
                    onClick={() => onSelectPitchBreak?.(pb.id)}
                    className="w-full text-left p-2 rounded-xl hover:bg-raised flex items-center justify-between text-xs cursor-pointer"
                  >
                    <span className="font-bold text-warning">Pitch Break</span>
                    <span className="font-mono text-muted text-[11px] tabular-nums">
                      {pb.lowerPitchDeg} ° @ {pb.splitPlanDistM.toFixed(1)} m
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Flashings & Ordering Schedule */}
          {(onSelectLineForFlashing || onOpenOrderModal) && (() => {
            const keyLines = assignableLines.filter((l) => l.flashingKind !== 'eave');
            const totalFlashingLm = flashingAssignments
              .reduce((sum, a) => sum + a.totalLinearMetres, 0)
              .toFixed(1);
            return (
              <div className="bg-surface border border-line p-3.5 rounded-xl space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[11px] font-bold text-ink-2 uppercase tracking-wider">
                      Flashings ({flashingAssignments.length}/{keyLines.length || assignableLines.length})
                    </div>
                    <span className="font-mono text-[11px] font-bold text-success tabular-nums">
                      {totalFlashingLm} lm
                    </span>
                  </div>

                  {!isLockedView &&
                    onChangeWindZoneCode &&
                    onChangeRoofProfileFamily &&
                    onChangeVentedRidge && (
                      <div className="p-2 rounded-xl bg-paper border border-line space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-mono uppercase tracking-wider text-muted font-bold">
                            Flashing Context
                          </span>
                          {onOpenFlashingRules && (
                            <button
                              type="button"
                              onClick={onOpenFlashingRules}
                              className="text-[11px] font-bold text-cobalt hover:text-cobalt cursor-pointer"
                            >
                              Flashing rules
                            </button>
                          )}
                        </div>
                        <div className="grid grid-cols-3 gap-1 text-[11px]">
                          <select
                            value={roofProfileFamily}
                            onChange={(e) =>
                              onChangeRoofProfileFamily(
                                e.target.value as Exclude<RoofProfileFamily, '*'>
                              )
                            }
                            className="bg-surface border border-line rounded-lg px-1.5 py-1 text-ink font-bold outline-none cursor-pointer"
                            aria-label="Inspector Profile Family"
                          >
                            <option value="corrugate">Corrugate</option>
                            <option value="trapezoidal">Trapezoid</option>
                            <option value="standing_seam">Stand Seam</option>
                          </select>
                          <select
                            value={windZoneCode}
                            onChange={(e) => onChangeWindZoneCode(e.target.value as WindZoneCode)}
                            className="bg-surface border border-line rounded-lg px-1.5 py-1 text-ink font-bold outline-none cursor-pointer"
                            aria-label="Inspector Wind Zone"
                          >
                            {(['L', 'M', 'H', 'VH', 'EH'] as const).map((wz) => (
                              <option key={wz} value={wz}>Wind {wz}</option>
                            ))}
                          </select>
                          <select
                            value={ventedRidge}
                            onChange={(e) =>
                              onChangeVentedRidge(e.target.value as VentedRidgeOption)
                            }
                            className="bg-surface border border-line rounded-lg px-1.5 py-1 text-ink font-bold outline-none cursor-pointer"
                            aria-label="Inspector Vented Ridge"
                          >
                            <option value="none">Std Ridge</option>
                            <option value="RV10P">RV10P</option>
                          </select>
                        </div>
                      </div>
                    )}

                {!isLockedView && staleFlashingReport?.hasChanges && onSyncStaleFlashings && (
                  <div className="p-2.5 rounded-xl bg-warning-tint border border-warning/30 flex items-center justify-between gap-2 text-[11px]">
                    <div className="min-w-0 text-warning">
                      <span className="font-bold block">
                        {staleFlashingReport.staleItems.length > 0
                          ? `${staleFlashingReport.staleItems.length} roof edge${staleFlashingReport.staleItems.length === 1 ? '' : 's'} changed`
                          : `${staleFlashingReport.orphanAssignments.length} removed edge assignment`}
                      </span>
                      <span className="text-[11px] text-warning block truncate">
                        Recalculate stick cuts &amp; drop orphans cleanly
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={onSyncStaleFlashings}
                      className="px-2.5 py-1.5 rounded-lg bg-cobalt hover:bg-cobalt-hover text-white font-bold text-[11px] flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Sync</span>
                    </button>
                  </div>
                )}

                {keyLines.length > 0 && (
                  <div className="space-y-1 max-h-44 overflow-y-auto pr-0.5">
                    {keyLines.map((line) => {
                      const assigned = flashingAssignments.find((a) => a.lineId === line.lineId);
                      const isStale = staleFlashingReport?.staleItems.some(
                        (s) => s.assignment.lineId === line.lineId
                      );
                      const hasMatchingRule = flashingRuleSet
                        ? Boolean(
                            resolveMatchingFlashingRule(flashingRuleSet.rules, line.flashingKind, {
                              roofProfileFamily,
                              windZone: windZoneCode,
                              ventedRidge
                            })
                          )
                        : true;
                      return (
                        <button
                          key={line.lineId}
                          type="button"
                          disabled={isLockedView || !onSelectLineForFlashing}
                          onClick={() => !isLockedView && onSelectLineForFlashing?.(line.lineId)}
                          className={`w-full text-left p-2 min-h-11 rounded-xl border flex items-center justify-between gap-2 text-xs transition-colors ${
                            isLockedView || !onSelectLineForFlashing ? 'cursor-default' : 'cursor-pointer'
                          } ${
                            isStale
                              ? 'bg-warning-tint border-warning/30'
                              : assigned
                              ? 'bg-success-tint border-success/30'
                              : !hasMatchingRule
                              ? 'bg-danger-tint border-danger/30'
                              : 'bg-paper border-line'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-ink truncate text-[11px]">
                              {line.label}
                            </div>
                            <div className="text-[11px] text-muted font-mono truncate tabular-nums">
                              {assigned
                                ? `${assigned.profileName} · ${assigned.quantity}×${assigned.pieceLengthLm} m`
                                : `${getFlashingKindDisplayLabel(line.flashingKind)} · ${line.trueSlopeLengthM.toFixed(2)} m`}
                            </div>
                          </div>
                          {isStale ? (
                            <span className="text-warning font-bold text-[11px] shrink-0">
                              Drifted
                            </span>
                          ) : assigned ? (
                            <span className="text-success font-bold text-[11px] flex items-center gap-0.5 shrink-0">
                              <Check className="w-3 h-3" />
                              <span>Set</span>
                            </span>
                          ) : !hasMatchingRule ? (
                            <span className="px-1.5 py-0.5 rounded bg-danger-tint border border-danger/30 text-danger font-bold text-[11px] shrink-0">
                              No rule
                            </span>
                          ) : !isLockedView ? (
                            <span className="text-cobalt font-bold text-[11px] shrink-0">
                              Draw
                            </span>
                          ) : (
                            <span className="text-muted font-mono text-[11px] shrink-0">
                              {line.trueSlopeLengthM.toFixed(1)} m
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}

                {!isInstalling && onOpenOrderModal && (
                  <button
                    onClick={() => {
                      onOpenOrderModal();
                      if (isMobile) onClose();
                    }}
                    className="w-full py-2.5 px-3 rounded-xl bg-cobalt hover:bg-cobalt-hover text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-none transition-colors cursor-pointer"
                  >
                    <ShoppingCart className="w-3.5 h-3.5" />
                    <span>Review &amp; Order BOM</span>
                  </button>
                )}
              </div>
            );
          })()}

          {/* Single-Storey Wall Cladding Schedule */}
          {(wallFacets.length > 0 || onBuildWallFaces) && (
            <div className="bg-surface border border-line p-3.5 rounded-xl space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-ink-2 uppercase tracking-wider">
                  <Building2 className="w-3.5 h-3.5 text-warning" />
                  <span>Wall Faces ({wallFacets.length})</span>
                </div>
                {wallFacets.length > 0 ? (
                  <span className="font-mono text-[11px] font-bold text-success tabular-nums">
                    {wallSummary.totalNetAreaM2.toFixed(1)} m² net
                  </span>
                ) : (
                  !isLockedView &&
                  onBuildWallFaces && (
                    <button
                      type="button"
                      onClick={onBuildWallFaces}
                      className="px-2 py-1 rounded-lg bg-warning-tint hover:bg-cobalt-hover-tint border border-warning/30 text-warning text-[11px] font-bold cursor-pointer"
                    >
                      Build Faces
                    </button>
                  )
                )}
              </div>

              {wallFacets.length > 0 && (
                <>
                  {/* Filter & Corner/Openings Quick Telemetry */}
                  <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-muted tabular-nums">
                    <span>
                      {wallSummary.externalCornersCount} ext · {wallSummary.internalCornersCount} notch · {wallSummary.returnFacesCount} ret
                    </span>
                    <span>
                      {openingsSchedule.totalCount} openings ({openingsSchedule.totalAreaM2.toFixed(1)} m²)
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-1 p-0.5 bg-paper rounded-xl border border-line text-[11px] font-bold">
                    {(
                      [
                        { id: 'all', label: `All (${wallFacets.length})` },
                        { id: 'undetailed', label: `Need (${wallSummary.undetailedCount})` },
                        { id: 'returns', label: `Ret (${wallSummary.returnFacesCount})` },
                        { id: 'parapets', label: `Par (${wallSummary.parapetFacesCount})` },
                        { id: 'secondary', label: `Sec (${wallSummary.secondaryFacesCount})` },
                        { id: 'wings', label: `Wing (${wallSummary.wingFacesCount})` }
                      ] as const
                    ).map((fOpt) => (
                      <button
                        key={fOpt.id}
                        type="button"
                        onClick={() => setWallFilterMode(fOpt.id)}
                        className={`px-2 py-1 rounded-lg cursor-pointer transition-colors ${
                          wallFilterMode === fOpt.id
                            ? 'bg-cobalt text-white'
                            : 'text-muted hover:text-ink'
                        }`}
                      >
                        {fOpt.label}
                      </button>
                    ))}
                  </div>

                  <div className="space-y-1 max-h-44 overflow-y-auto pr-0.5">
                    {filteredWallFacets.map((wf) => {
                      const prim = getFacetPrimaryDisplayCladding(wf);
                      const meta = getWallCladdingMeta(prim);
                      const m = computeWallFacetMetrics(wf);
                      const isUndetailed = isWallFacetUndetailed(wf);
                      const isRet = returnFacetIdSet.has(wf.id);
                      return (
                        <button
                          key={wf.id}
                          type="button"
                          onClick={() => {
                            onSelectWallFacet?.(wf.id);
                          }}
                          className={`w-full text-left p-2 rounded-xl border flex items-center justify-between gap-2 text-xs cursor-pointer transition-colors ${
                            isUndetailed
                              ? 'bg-warning-tint border-warning/30 hover:border-warning/30'
                              : 'bg-paper border-line hover:border-line'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="w-5 h-5 rounded-md flex items-center justify-center font-mono font-bold text-[11px] text-ink border border-line shrink-0"
                              style={{ backgroundColor: meta.hex }}
                            >
                              {wf.code}
                            </span>
                            <div className="min-w-0">
                              <div className="font-bold text-ink truncate text-[11px] tabular-nums">
                                {wf.lengthM.toFixed(2)} m × {wf.heightM.toFixed(2)} m ·{' '}
                                {wf.regions && wf.regions.length > 1
                                  ? `${wf.regions.length} zones`
                                  : meta.shortLabel}
                                {isRet ? ' · Ret' : ''}
                                {getWallFacetKind(wf) !== 'exterior' && !isRet
                                  ? ` · ${getWallFacetKindMeta(getWallFacetKind(wf)).shortLabel}`
                                  : ''}
                              </div>
                              <div className="text-[11px] text-muted font-mono tabular-nums">
                                {wf.openings.length} openings · {m.netCladdingAreaM2.toFixed(1)} m²
                              </div>
                            </div>
                          </div>
                          {onOpenWallElevation && (
                            <span
                              onClick={(ev) => {
                                ev.stopPropagation();
                                onOpenWallElevation(wf.id);
                                if (isMobile) onClose();
                              }}
                              className="text-[11px] font-bold text-cobalt hover:text-cobalt shrink-0"
                            >
                              {isUndetailed ? 'Detail' : 'Edit'}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {wallSummary.byCladding.length > 0 && (
                    <div className="pt-1.5 border-t border-line space-y-1 text-[11px] tabular-nums">
                      {wallSummary.byCladding.map((grp) => (
                        <div
                          key={grp.claddingType}
                          className="flex items-center justify-between gap-2 text-ink-2"
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className="w-2 h-2 rounded-xs shrink-0"
                              style={{ backgroundColor: grp.hex }}
                            />
                            <span className="truncate">{grp.shortLabel}</span>
                          </div>
                          <span className="font-mono text-muted shrink-0">
                            {grp.linealM.toFixed(1)} m · {grp.netAreaM2.toFixed(1)} m²
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* Tools Shortcuts */}
          <div className="pt-1 space-y-2">
            {onOpenCutList && (
              <button
                onClick={() => {
                  onOpenCutList();
                  if (isMobile) onClose();
                }}
                className="w-full py-3 px-3.5 rounded-xl bg-raised hover:bg-sunken text-ink text-xs font-bold transition-all cursor-pointer flex items-center justify-between border border-line"
              >
                <div className="flex items-center gap-2">
                  <FileSpreadsheet className="w-4 h-4 text-cobalt" />
                  <span>{isInstalling ? 'Install Sequence & Packs' : 'Sheet Cut & Offcut Plan'}</span>
                </div>
                <ArrowRight className="w-3.5 h-3.5 text-muted" />
              </button>
            )}

            {!isInstalling && onOpenAiCopilot && (
              <button
                onClick={() => {
                  onOpenAiCopilot();
                  if (isMobile) onClose();
                }}
                className="w-full py-3 px-3.5 rounded-xl bg-cobalt-tint hover:bg-cobalt-tint text-ink-2 text-xs font-bold transition-all cursor-pointer flex items-center justify-between border border-line"
              >
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-ink-2" />
                  <span>AI Copilot &amp; NZBC Audit</span>
                </div>
                <ArrowRight className="w-3.5 h-3.5 text-ink-2" />
              </button>
            )}
          </div>
        </div>
      )}
      </motion.div>
    </div>
  );

  // Mobile: Render as native slide-up Bottom Sheet (40–85% viewport height) with compositor motion
  if (isMobile) {
    return (
      <AnimatePresence>
        {isOpen && (
          <motion.div
            variants={jobBackdropVariants}
            initial={reduced ? false : 'closed'}
            animate="open"
            exit={reduced ? undefined : 'closed'}
            className="fixed inset-0 z-50 bg-ink/40 flex flex-col justify-end"
            onClick={onClose}
          >
            <motion.div
              variants={inspectorMobileSheetVariants}
              initial={reduced ? false : 'closed'}
              animate="open"
              exit={reduced ? undefined : 'closed'}
              onClick={(e) => e.stopPropagation()}
              className="w-full bg-surface border-t border-line text-ink rounded-t-2xl shadow-none flex flex-col min-h-[42dvh] max-h-[85dvh] pb-[env(safe-area-inset-bottom)]"
            >
              {/* Drag Handle + Entity-Specific Header */}
              <div className="pt-2.5 pb-2.5 px-3.5 border-b border-line bg-surface rounded-t-2xl space-y-2 shrink-0">
                <div className="w-10 h-1.5 bg-line-strong rounded-full mx-auto" />
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Sliders className="w-4 h-4 text-cobalt shrink-0" />
                    <h3 className="font-bold text-[13px] tracking-tight text-ink truncate tabular-nums">
                      {inspectorEntityTitle}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={onClose}
                    className="min-h-[44px] min-w-[44px] rounded-lg bg-surface hover:bg-sunken border border-line flex items-center justify-center text-ink hover:text-ink cursor-pointer shrink-0"
                    aria-label="Close Inspector"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              {inspectorBody}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    );
  }

  if (embeddedInRightPanel) {
    if (!isOpen) return null;
    return (
      <div className="w-full flex-1 min-h-0 bg-surface text-ink flex flex-col">
        {inspectorBody}
      </div>
    );
  }

  // Desktop / Large Tablet: Side-by-side right CAD panel with continuous slide
  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          variants={inspectorDrawerVariants}
          initial={reduced ? false : 'closed'}
          animate="open"
          exit={reduced ? undefined : 'closed'}
          className="w-80 xl:w-96 shrink-0 bg-surface border-l border-line text-ink flex flex-col h-full min-h-0 shadow-none z-20"
        >
          <div className="p-3 border-b border-line flex items-center justify-between gap-2 bg-surface shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <Sliders className="w-4 h-4 text-cobalt shrink-0" />
              <h3 className="font-bold text-xs uppercase tracking-wider text-ink truncate tabular-nums">
                {inspectorEntityTitle}
              </h3>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-lg bg-surface hover:bg-sunken border border-line flex items-center justify-center text-ink-2 hover:text-ink transition-colors cursor-pointer shrink-0"
              title="Close Inspector"
              aria-label="Close Inspector"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {inspectorBody}
        </motion.div>
      )}
    </AnimatePresence>
  );
};
