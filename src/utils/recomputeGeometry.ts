import { evaluateRoofCompliance } from '../data/nzRoofingProfiles';
import type {
  CoilMaterial,
  ExposureZone,
  FlashingProfile,
  Project,
  RoofingProfile,
  WindZone
} from '../types/crm';
import type {
  OffcutConfig,
  OffcutLayAttempt,
  OffcutSiteOverride
} from '../types/offcutPlan';
import type {
  AssignableRoofLine,
  EaveHeightConstraintConflict,
  ExactRoofModelSnapshot,
  FlashingRebuildConflict,
  FlashingRuleContext,
  FlashingRuleSet,
  LayoutResult,
  OrderPack,
  PitchBreakLine,
  PitchRuleConflict,
  RoofAsset,
  RoofBomSummary,
  RoofFlashingAssignment,
  RoofLevel,
  RoofLineFlashingKind,
  RoofPlane,
  RoofProfileFamily,
  SheetOrderComparisonSummary,
  SheetOrderMode,
  SheetSpec,
  TakeoffCompletenessReport,
  VentedRidgeOption,
  WallPlan
} from '../types/exactRoofing';
import { syncPlanesWithEaveHeightConstraints } from './eaveHeightSolver';
import {
  deduplicateRoofPlanes,
  getAssignableRoofLinesMultiLevel
} from './exactRoofingEngine';
import {
  detectStaleFlashingAssignments,
  loadFlashingRuleSet,
  normalizeProfileFamily,
  normalizeWindZoneCode,
  type StaleFlashingReport
} from './flashingRules';
import {
  checkRoofAreaSanity,
  computeTruthfulRoofAreaM2,
  createRoofPipelineState,
  ensureBom,
  ensureLayout
} from './roofPipeline';
import { DEFAULT_ARCHITECTURAL_PROFILES } from './sheetMetalGeometry';
import { offcutProfileKeyForFamily } from './offcutPlan/config';
import { evaluateTakeoffCompleteness } from './takeoffCompleteness';
import { syncWallPlanWithRoof } from './wallCladdingEngine';

/**
 * AUTHORITATIVE GEOMETRY RECOMPUTE & INVALIDATION ORDER
 * ====================================================
 * Every UI geometry mutation (ExactRoofingHub) and MCP geometry write tool routes through
 * `recomputeRoofModelState` / `recomputeJobGeometryState` in one coherent synchronous pass:
 *
 *   1. Mutate source model (pin/clear eave height, pitch change, outline/skeleton edit, seed/import, rebuild faces)
 *   2. Solve eave constraints (`syncPlanesWithEaveHeightConstraints` / `eaveHeightSolver`) -> update plane Z & conflicts
 *   3. Extract CURRENT assignable roof lines (`getAssignableRoofLinesMultiLevel`) from solved planes & edges
 *   4. Refresh/rebuild flashings (`detectStaleFlashingAssignments`) -> update lengths, pitches, eave heights, sticks;
 *      re-resolve rule-owned assignments on edge role change; emit structured `FlashingRebuildConflict`s on
 *      orphaned or role-mismatched user overrides (never leaving stale geometry in BOM or silently discarding manual work)
 *   5. Sync wall plan (`syncWallPlanWithRoof`) if present
 *   6. Evaluate NZMRM minimum-pitch compliance (`evaluatePlanesPitchCompliance`) + roof area sanity
 *   7. Rebuild cutting layout (`ensureLayout`), Bill of Materials & OrderPack (`ensureBom`)
 *   8. Evaluate completeness (`evaluateTakeoffCompleteness`) with eave, flashing, pitch & dirty-face conflicts
 */

export const DEFAULT_ROOF_SHEET_SPEC: SheetSpec = {
  coverWidth: 0.762,
  maxLength: 6.0,
  endLap: 0.15,
  overhang: 0.05
};

export function extractLevelsFromSnapshot(
  snapshot: ExactRoofModelSnapshot | undefined | null
): RoofLevel[] {
  if (!snapshot) return [];
  if (Array.isArray(snapshot.levels) && snapshot.levels.length > 0) {
    return snapshot.levels;
  }
  if (
    snapshot.outline &&
    Array.isArray(snapshot.outline.points) &&
    snapshot.outline.points.length >= 3
  ) {
    return [
      {
        id: snapshot.activeLevelId || snapshot.outline.levelId || 'level-1',
        code: 'L1',
        name: 'Main Roof',
        eaveHeightM: snapshot.outline.edges[0]?.eaveHeightM ?? 2.7,
        outline: {
          ...snapshot.outline,
          levelId: snapshot.activeLevelId || snapshot.outline.levelId || 'level-1'
        },
        skeleton: snapshot.skeleton || []
      }
    ];
  }
  return [];
}

function resolveDefaultProfileName(
  profileName?: RoofingProfile | string,
  family?: RoofProfileFamily
): string {
  if (profileName && profileName.trim().length > 0) return profileName;
  if (family === 'trapezoidal') return 'TRS 5 (Plumbdeck)';
  if (family === 'standing_seam') return 'TRS Super Seam 450';
  return 'TRS Corrugate 0.55mm';
}

export function evaluatePlanesPitchCompliance(
  planes: RoofPlane[],
  options: {
    profileName?: RoofingProfile | string;
    materialName?: CoilMaterial | string;
    windZone?: WindZone | string;
    exposureZone?: ExposureZone | string;
    roofProfileFamily?: RoofProfileFamily;
  } = {}
): PitchRuleConflict[] {
  const conflicts: PitchRuleConflict[] = [];
  const profileName = resolveDefaultProfileName(options.profileName, options.roofProfileFamily);

  deduplicateRoofPlanes(planes)
    .filter((p) => !p.isVirtualAssetPlane && Number.isFinite(p.pitchDeg) && p.pitchDeg > 0)
    .forEach((plane) => {
      const compliance = evaluateRoofCompliance({
        profileName,
        materialName: options.materialName,
        windZone: options.windZone,
        exposureZone: options.exposureZone,
        pitchDeg: plane.pitchDeg,
        maxRunM: plane.slopeLength
      });
      if (compliance.pitchConflict) {
        conflicts.push({
          id: `pitch-conflict-${plane.id}`,
          planeId: plane.id,
          planeCode: plane.code,
          pitchDeg: plane.pitchDeg,
          minAllowedDeg: compliance.spec.minPitchDeg,
          profileName: compliance.spec.displayName,
          message: `Face ${plane.code} (${plane.name}): ${compliance.pitchMessage}`
        });
      }
    });

  return conflicts;
}

export interface RecomputeRoofModelParams {
  levels: RoofLevel[];
  planes: RoofPlane[];
  assets?: RoofAsset[];
  pitchBreaks?: PitchBreakLine[];
  flashingAssignments?: RoofFlashingAssignment[];
  previousFlashingConflicts?: FlashingRebuildConflict[];
  wallPlan?: WallPlan | null;
  sheetSpec?: SheetSpec;
  sheetOrderMode?: SheetOrderMode;
  sheetOrderComparison?: SheetOrderComparisonSummary;
  startPlaneId?: string | null;
  siteOverride?: OffcutSiteOverride;
  layAttempt?: OffcutLayAttempt;
  offcutConfig?: OffcutConfig;
  offcutProfileKey?: string;
  outOfScopeLineIds?: string[];
  outOfScopeKinds?: RoofLineFlashingKind[];
  flashingContext?: FlashingRuleContext;
  flashingRuleSet?: FlashingRuleSet;
  libraryProfiles?: FlashingProfile[];
  project?: Project;
  profileName?: RoofingProfile | string;
  materialName?: CoilMaterial | string;
  windZone?: WindZone | string;
  exposureZone?: ExposureZone | string;
  roofProfileFamily?: RoofProfileFamily;
  ventedRidge?: VentedRidgeOption;
  resetUnpinnedToLevelDefault?: boolean;
  isFacesDirty?: boolean;
  skipLayout?: boolean;
  skipBom?: boolean;
  measureLocked?: boolean;
  measureConfirmedAt?: string;
  measureConfirmedBy?: string;
  ruleSetVersion?: number;
  ruleSetCapturedAt?: string;
  ruleSetRevision?: string;
}

export interface RecomputeRoofModelResult {
  levels: RoofLevel[];
  planes: RoofPlane[];
  wallPlan: WallPlan | null;
  eaveHeightConflicts: EaveHeightConstraintConflict[];
  flashingConflicts: FlashingRebuildConflict[];
  pitchConflicts: PitchRuleConflict[];
  warnings: string[];
  assignableLines: AssignableRoofLine[];
  staleFlashingReport: StaleFlashingReport;
  flashingAssignments: RoofFlashingAssignment[];
  areaSanity: ReturnType<typeof checkRoofAreaSanity>;
  layout: LayoutResult | null;
  bom: RoofBomSummary | null;
  orderPack: OrderPack | null;
  completenessReport: TakeoffCompletenessReport;
}

export function recomputeRoofModelState(
  params: RecomputeRoofModelParams
): RecomputeRoofModelResult {
  const levels = params.levels;
  const rawPlanes = deduplicateRoofPlanes(params.planes || []);
  const assets = params.assets || [];
  const pitchBreaks = params.pitchBreaks || [];
  const sheetSpec = params.sheetSpec ?? DEFAULT_ROOF_SHEET_SPEC;
  const sheetOrderMode: SheetOrderMode = params.sheetOrderMode ?? 'practical';
  const isFacesDirty = Boolean(params.isFacesDirty);

  // 1 & 2. Solve eave constraints & synchronize level edges + plane Zs
  const {
    levels: syncedLevels,
    planes: syncedPlanes,
    solution: eaveSolution
  } = syncPlanesWithEaveHeightConstraints(levels, rawPlanes, {
    resetUnpinnedToLevelDefault: params.resetUnpinnedToLevelDefault
  });

  // 3. Extract current assignable roof lines
  const assignableLines = getAssignableRoofLinesMultiLevel(
    syncedLevels,
    syncedPlanes,
    assets,
    pitchBreaks
  );

  // 4. Synchronize / rebuild flashings against current edges
  const ruleSet = params.flashingRuleSet ?? loadFlashingRuleSet();
  const libraryProfiles =
    params.libraryProfiles ?? [
      ...(params.project?.flashingProfiles || []),
      ...DEFAULT_ARCHITECTURAL_PROFILES
    ];
  const flashingContext: FlashingRuleContext = params.flashingContext ?? {
    roofProfileFamily:
      params.roofProfileFamily ?? normalizeProfileFamily(params.project?.profile),
    windZone: params.windZone ?? normalizeWindZoneCode(params.project?.windZone),
    ventedRidge: params.ventedRidge ?? 'none',
    materialName: params.materialName ?? params.project?.material,
    colorName: params.project?.colorName,
    outOfScopeLineIds: params.outOfScopeLineIds,
    outOfScopeKinds: params.outOfScopeKinds
  };

  const staleFlashingReport = detectStaleFlashingAssignments(
    assignableLines,
    params.flashingAssignments || [],
    {
      flashingContext,
      libraryProfiles,
      ruleSet,
      previousConflicts: params.previousFlashingConflicts
    }
  );

  // 5. Sync wall plan
  const syncedWallPlan = params.wallPlan
    ? syncWallPlanWithRoof(params.wallPlan, syncedLevels, syncedPlanes)
    : params.wallPlan ?? null;

  // 6. Pitch compliance & area sanity
  const pitchConflicts = evaluatePlanesPitchCompliance(syncedPlanes, {
    profileName: params.profileName ?? params.project?.profile,
    materialName: params.materialName ?? params.project?.material,
    windZone: params.windZone ?? params.project?.windZone,
    exposureZone: params.exposureZone ?? params.project?.exposureZone,
    roofProfileFamily: params.roofProfileFamily ?? flashingContext.roofProfileFamily
  });
  const areaSanity = checkRoofAreaSanity(syncedLevels, syncedPlanes);

  // 7. Rebuild sheet cutting layout
  let pipe = createRoofPipelineState({
    levels: syncedLevels,
    planes: syncedPlanes,
    dirty: {
      skeleton: false,
      faces: isFacesDirty,
      layout: !isFacesDirty && !params.skipLayout && syncedPlanes.length > 0,
      bom: !params.skipBom
    }
  });

  if (!isFacesDirty && !params.skipLayout && syncedPlanes.length > 0) {
    pipe = ensureLayout(pipe, {
      sheetSpec,
      sheetOrderMode,
      startPlaneId: params.startPlaneId ?? undefined,
      siteOverride: params.siteOverride,
      layAttempt: params.layAttempt,
      offcutConfig: params.offcutConfig,
      offcutProfileKey: params.offcutProfileKey,
      assets,
      pitchBreaks,
      strictDirtyCheck: true
    }).state;
  }

  // 8. Evaluate completeness with eave, flashing, pitch & dirty-faces issues
  const completenessReport = evaluateTakeoffCompleteness({
    levels: syncedLevels,
    planes: syncedPlanes,
    assignableLines,
    flashingAssignments: staleFlashingReport.syncedAssignments,
    wallPlan: syncedWallPlan,
    assets,
    areaSanity,
    outOfScopeLineIds: params.outOfScopeLineIds,
    outOfScopeKinds: params.outOfScopeKinds,
    flashingConflicts: staleFlashingReport.flashingConflicts,
    pitchConflicts,
    isFacesDirty
  });

  let bom: RoofBomSummary | null = null;
  let orderPack: OrderPack | null = null;
  if (!params.skipBom) {
    const bomRes = ensureBom(pipe, {
      sheetSpec,
      sheetOrderMode,
      comparisonSummary: params.sheetOrderComparison,
      startPlaneId: params.startPlaneId ?? undefined,
      siteOverride: params.siteOverride,
      layAttempt: params.layAttempt,
      offcutConfig: params.offcutConfig,
      offcutProfileKey: params.offcutProfileKey,
      assets,
      pitchBreaks,
      assignments: staleFlashingReport.syncedAssignments,
      assignableLines,
      strictDirtyCheck: !isFacesDirty && syncedPlanes.length > 0,
      strictAreaSanity: false,
      project: params.project,
      libraryProfiles,
      wallPlan: syncedWallPlan,
      completenessReport,
      locked: params.measureLocked,
      confirmedAt: params.measureConfirmedAt,
      confirmedBy: params.measureConfirmedBy,
      roofProfileFamily: params.roofProfileFamily ?? flashingContext.roofProfileFamily,
      ventedRidge: params.ventedRidge ?? flashingContext.ventedRidge,
      ruleSetVersion: params.ruleSetVersion ?? ruleSet.version,
      ruleSetCapturedAt: params.ruleSetCapturedAt,
      ruleSetRevision: params.ruleSetRevision
    });
    pipe = bomRes.state;
    bom = bomRes.bom;
    orderPack = bomRes.orderPack;
  }

  const warnings: string[] = [];
  staleFlashingReport.warnings.forEach((w) => {
    if (!warnings.includes(w)) warnings.push(w);
  });
  pitchConflicts.forEach((pc) => {
    if (!warnings.includes(pc.message)) warnings.push(pc.message);
  });
  if (!areaSanity.ok && areaSanity.warning && !warnings.includes(areaSanity.warning)) {
    warnings.push(areaSanity.warning);
  }

  return {
    levels: syncedLevels,
    planes: syncedPlanes,
    wallPlan: syncedWallPlan,
    eaveHeightConflicts: eaveSolution.conflicts,
    flashingConflicts: staleFlashingReport.flashingConflicts,
    pitchConflicts,
    warnings,
    assignableLines,
    staleFlashingReport,
    flashingAssignments: staleFlashingReport.syncedAssignments,
    areaSanity,
    layout: pipe.layout,
    bom,
    orderPack,
    completenessReport
  };
}

export interface RecomputeJobGeometryResult {
  project: Project;
  snapshot: ExactRoofModelSnapshot;
  levels: RoofLevel[];
  planes: RoofPlane[];
  conflicts: EaveHeightConstraintConflict[];
  eaveHeightConflicts: EaveHeightConstraintConflict[];
  flashingConflicts: FlashingRebuildConflict[];
  pitchConflicts: PitchRuleConflict[];
  warnings: string[];
  assignableLines: AssignableRoofLine[];
  staleFlashingReport: StaleFlashingReport;
  layout: LayoutResult | null;
  bom: RoofBomSummary;
  orderPack: OrderPack;
  completenessReport: TakeoffCompletenessReport;
}

/**
 * Recomputes dependent job state for MCP & server pipelines using `recomputeRoofModelState`.
 */
export function recomputeJobGeometryState(params: {
  project: Project;
  snapshot?: ExactRoofModelSnapshot;
  sheetOrderMode?: SheetOrderMode;
  resetUnpinnedToLevelDefault?: boolean;
  actorName?: string;
}): RecomputeJobGeometryResult {
  const baseSnapshot: ExactRoofModelSnapshot | undefined =
    params.snapshot ?? (params.project.roofPlanModel as ExactRoofModelSnapshot | undefined);

  if (!baseSnapshot) {
    throw new Error('Job does not have an ExactRoofing roofPlanModel to recompute.');
  }

  const levels = extractLevelsFromSnapshot(baseSnapshot);
  const sheetOrderMode: SheetOrderMode =
    params.sheetOrderMode ?? baseSnapshot.sheetOrderMode ?? 'practical';
  const libraryProfiles = [
    ...(params.project.flashingProfiles || []),
    ...DEFAULT_ARCHITECTURAL_PROFILES
  ];
  const ruleSet = baseSnapshot.appliedRulesSnapshot || loadFlashingRuleSet();
  const roofProfileFamily =
    baseSnapshot.roofProfileFamily || normalizeProfileFamily(params.project.profile);
  const windZone = baseSnapshot.windZoneCode || normalizeWindZoneCode(params.project.windZone);
  const ventedRidge = baseSnapshot.ventedRidge || 'none';

  const result = recomputeRoofModelState({
    levels,
    planes: baseSnapshot.planes || [],
    assets: baseSnapshot.assets || [],
    pitchBreaks: baseSnapshot.pitchBreaks || [],
    flashingAssignments: baseSnapshot.flashingAssignments || [],
    previousFlashingConflicts: baseSnapshot.flashingConflicts || [],
    wallPlan: baseSnapshot.wallPlan,
    sheetSpec: DEFAULT_ROOF_SHEET_SPEC,
    sheetOrderMode,
    startPlaneId: baseSnapshot.startPlaneId,
    siteOverride: baseSnapshot.siteOverride ?? params.project.siteOverride,
    offcutProfileKey: offcutProfileKeyForFamily(roofProfileFamily),
    outOfScopeLineIds: baseSnapshot.outOfScopeLineIds,
    outOfScopeKinds: baseSnapshot.outOfScopeKinds,
    flashingContext: {
      roofProfileFamily,
      windZone,
      ventedRidge,
      materialName: params.project.material,
      colorName: params.project.colorName,
      outOfScopeLineIds: baseSnapshot.outOfScopeLineIds,
      outOfScopeKinds: baseSnapshot.outOfScopeKinds
    },
    flashingRuleSet: ruleSet,
    libraryProfiles,
    project: params.project,
    profileName: params.project.profile,
    materialName: params.project.material,
    windZone: params.project.windZone,
    exposureZone: params.project.exposureZone,
    roofProfileFamily,
    ventedRidge,
    resetUnpinnedToLevelDefault: params.resetUnpinnedToLevelDefault,
    measureLocked: baseSnapshot.measureLocked,
    measureConfirmedAt: baseSnapshot.measureConfirmedAt,
    measureConfirmedBy: baseSnapshot.measureConfirmedBy,
    ruleSetVersion: baseSnapshot.ruleSetVersion ?? ruleSet.version,
    ruleSetCapturedAt: baseSnapshot.ruleSetCapturedAt,
    ruleSetRevision: baseSnapshot.ruleSetRevision
  });

  const primaryLevel = result.levels[0];
  const modeledArea = computeTruthfulRoofAreaM2(result.planes);
  const nowIso = new Date().toISOString();

  const updatedSnapshot: ExactRoofModelSnapshot = {
    ...baseSnapshot,
    sheetOrderMode,
    outline: primaryLevel?.outline ?? baseSnapshot.outline,
    skeleton: primaryLevel?.skeleton ?? baseSnapshot.skeleton,
    planes: result.planes,
    levels: result.levels,
    activeLevelId: baseSnapshot.activeLevelId || primaryLevel?.id || 'level-1',
    siteOverride: baseSnapshot.siteOverride ?? params.project.siteOverride,
    flashingAssignments: result.flashingAssignments,
    flashingConflicts: result.flashingConflicts,
    eaveHeightConflicts: result.eaveHeightConflicts,
    pitchConflicts: result.pitchConflicts,
    wallPlan: result.wallPlan,
    layout: result.layout ?? undefined,
    bom: result.bom ?? undefined,
    orderPack: result.orderPack,
    lastUpdatedAt: nowIso,
    updatedBy: params.actorName || baseSnapshot.updatedBy || 'MCP Agent'
  };

  const updatedProject: Project = {
    ...params.project,
    roofAreaM2: modeledArea > 0 ? modeledArea : params.project.roofAreaM2,
    roofPlanModel: updatedSnapshot
  };

  return {
    project: updatedProject,
    snapshot: updatedSnapshot,
    levels: result.levels,
    planes: result.planes,
    conflicts: result.eaveHeightConflicts,
    eaveHeightConflicts: result.eaveHeightConflicts,
    flashingConflicts: result.flashingConflicts,
    pitchConflicts: result.pitchConflicts,
    warnings: result.warnings,
    assignableLines: result.assignableLines,
    staleFlashingReport: result.staleFlashingReport,
    layout: result.layout,
    bom: result.bom!,
    orderPack: result.orderPack!,
    completenessReport: result.completenessReport
  };
}
